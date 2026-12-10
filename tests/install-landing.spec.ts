import { expect, test, type Page } from "@playwright/test";
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { apps, findApp } from "../src/lib/catalog";
import builds from "../src/server/catalog-builds.json";

const app = findApp("ps-remote-play")!;
const landing = `/install/${app.id}`;
const keyPath = "/install-assets/owner-test-public-key.json";
const secretMarker = "TAPLI_TEST_SECRET";
const manifestPath =
  "https://sdmntprnortheu.oaiusercontent.com/files/00000000-0000-4000-8000-000000000001/raw";

type OwnerTestPayload = {
  v: number;
  purpose: string;
  appId: string;
  bundleIdentifier: string;
  bundleVersion: string;
  manifestUrl: string;
  issuedAt: number;
  expiresAt: number;
};

function manifestUrl(expiresAt: number) {
  const url = new URL(manifestPath);
  url.searchParams.set("se", new Date(expiresAt).toISOString());
  url.searchParams.set("sp", "r");
  url.searchParams.set("sig", secretMarker);
  return url.toString();
}

function payload(overrides: Partial<OwnerTestPayload> = {}): OwnerTestPayload {
  const now = Date.now();
  const value = {
    v: 1,
    purpose: "owner-installation-test",
    appId: app.id,
    bundleIdentifier: "com.playstation.psremoteplay",
    bundleVersion: "1753",
    issuedAt: now,
    expiresAt: now + 10 * 60 * 1000,
    ...overrides,
  };
  return {
    ...value,
    manifestUrl:
      overrides.manifestUrl || manifestUrl(value.expiresAt + 60 * 1000),
  };
}

function fragment(value: OwnerTestPayload, key: KeyObject) {
  const bytes = Buffer.from(JSON.stringify(value));
  const signature = sign("sha256", bytes, {
    key,
    dsaEncoding: "ieee-p1363",
  });
  return `#test=${bytes.toString("base64url")}.${signature.toString("base64url")}`;
}

function tamperSignature(value: string) {
  const [encoded, signed] = value.slice("#test=".length).split(".");
  const bytes = Buffer.from(signed, "base64url");
  bytes[0] ^= 1;
  return `#test=${encoded}.${bytes.toString("base64url")}`;
}

async function fixtureKey(page: Page) {
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const publicJwk = keys.publicKey.export({ format: "jwk" });
  await page.route(`**${keyPath}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      body: JSON.stringify(publicJwk),
    });
  });
  return keys.privateKey;
}

async function changeFragment(page: Page, value: string) {
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, value);
}

async function expectDisabled(page: Page) {
  const button = page.locator("#install-button");
  await expect(button).not.toHaveAttribute("href", /.+/);
  await expect(button).toHaveAttribute("aria-disabled", "true");
}

test("each catalog app has its own installation page and a gated install button", async ({
  request,
  page,
}) => {
  const keyResponse = await request.get(keyPath);
  expect(keyResponse.status()).toBe(200);
  const actualPublicKey = await keyResponse.json();
  expect(actualPublicKey).toMatchObject({ kty: "EC", crv: "P-256" });
  expect(actualPublicKey.x).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(actualPublicKey.y).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(actualPublicKey).not.toHaveProperty("d");
  expect(actualPublicKey).not.toHaveProperty("privateKey");
  for (const item of apps) {
    const response = await request.get(`/install/${item.id}`);
    expect(response.status(), item.id).toBe(200);
    const html = await response.text();
    const heading = /<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1];
    expect(heading?.replace(/<[^>]*>/g, ""), item.id).toBe(item.name);
    expect(html, item.id).toContain('id="install-button"');
    expect(response.headers()["referrer-policy"], item.id).toBe("no-referrer");
    expect(response.headers()["cache-control"], item.id).toContain("no-store");
  }
  await page.goto(landing);
  await expect(
    page.getByRole("heading", { level: 1, name: app.name, exact: true }),
  ).toBeVisible();
  await expect(page.locator("#install-button")).toHaveText("Установить");
  await expectDisabled(page);
  await expect(page.getByRole("main")).toContainText(/подпись/i);
  const missing = await request.get("/install/no-such-application");
  expect(missing.status()).toBe(404);
});

test("a valid owner test link enables the iOS installer without sending its secret to the site", async ({
  page,
}) => {
  const privateKey = await fixtureKey(page);
  const value = payload();
  const hash = fragment(value, privateKey);
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url())) {
      requests.push(
        JSON.stringify({
          url: request.url(),
          headers: request.headers(),
          body: request.postData(),
        }),
      );
    }
  });
  await page.goto(landing + hash);
  const button = page.locator("#install-button");
  await expect(button).toHaveAttribute("href", /^itms-services:\/\//);
  await expect(button).not.toHaveAttribute("aria-disabled", "true");
  const href = await button.getAttribute("href");
  const installUrl = new URL(href!);
  expect(installUrl.protocol).toBe("itms-services:");
  expect(installUrl.searchParams.get("action")).toBe("download-manifest");
  expect(installUrl.searchParams.get("url")).toBe(value.manifestUrl);
  // The actual custom scheme is not followed in desktop automation.
  expect(requests.some((request) => request.includes(keyPath))).toBe(true);
  for (const request of requests) {
    expect(request).not.toContain(secretMarker);
    expect(request).not.toContain(hash.slice("#test=".length));
    expect(request).not.toContain("oaiusercontent.com");
  }
  const visibleText = await page.locator("body").innerText();
  expect(visibleText).not.toContain(secretMarker);
  expect(visibleText).not.toContain(value.manifestUrl);
  await changeFragment(page, "");
  await expect(page.locator("#install-status")).toHaveAttribute(
    "data-state",
    /missing|invalid/,
  );
  await expectDisabled(page);
});

test("forged, wrong-app, expired and unsafe signed links cannot launch an installation", async ({
  page,
}) => {
  const privateKey = await fixtureKey(page);
  // Start with a link in the navigation URL, then change it after hydration has
  // demonstrably verified the first link and attached its hash-change handler.
  await page.goto(landing + fragment(payload(), privateKey));
  await expect(page.locator("#install-button")).toHaveAttribute(
    "href",
    /^itms-services:\/\//,
  );
  const now = Date.now();
  const credentialUrl = new URL(manifestUrl(now + 20 * 60 * 1000));
  credentialUrl.username = "unexpected-user";
  credentialUrl.password = "unexpected-secret";
  const cases: Array<[string, string]> = [
    ["malformed", "#test=not-a-signed-link"],
    ["forged", tamperSignature(fragment(payload(), privateKey))],
    ["wrong app", fragment(payload({ appId: "rutube" }), privateKey)],
    [
      "wrong bundle",
      fragment(
        payload({ bundleIdentifier: "test.other.application" }),
        privateKey,
      ),
    ],
    [
      "wrong build",
      fragment(payload({ bundleVersion: "unissued-build" }), privateKey),
    ],
    [
      "expired",
      fragment(
        payload({ issuedAt: now - 120000, expiresAt: now - 60000 }),
        privateKey,
      ),
    ],
    [
      "future issuance",
      fragment(
        payload({ issuedAt: now + 60000, expiresAt: now + 600000 }),
        privateKey,
      ),
    ],
    [
      "excessive lifetime",
      fragment(payload({ expiresAt: now + 31 * 60 * 1000 }), privateKey),
    ],
    [
      "non-HTTPS source",
      fragment(
        payload({
          manifestUrl: manifestUrl(now + 20 * 60 * 1000).replace(
            "https:",
            "http:",
          ),
        }),
        privateKey,
      ),
    ],
    [
      "URI credentials",
      fragment(payload({ manifestUrl: credentialUrl.toString() }), privateKey),
    ],
    [
      "foreign source",
      fragment(
        payload({
          manifestUrl:
            "https://example.invalid/manifest.plist?sig=" + secretMarker,
        }),
        privateKey,
      ),
    ],
    [
      "provider credential expires first",
      fragment(payload({ manifestUrl: manifestUrl(now + 60000) }), privateKey),
    ],
  ];
  for (const [label, invalid] of cases) {
    // A preceding valid state makes accidental retention of an old link observable.
    await changeFragment(page, fragment(payload(), privateKey));
    await expect(page.locator("#install-button"), label).toHaveAttribute(
      "href",
      /^itms-services:\/\//,
    );
    await changeFragment(page, invalid);
    await expect(page.locator("#install-status"), label).toHaveAttribute(
      "data-state",
      /invalid|expired/,
    );
    await expectDisabled(page);
  }
});

test("an already open installation page disables its button when the test link expires", async ({
  page,
}) => {
  const privateKey = await fixtureKey(page);
  const now = Date.now();
  await page.goto(
    landing +
      fragment(payload({ issuedAt: now, expiresAt: now + 10000 }), privateKey),
  );
  await expect(page.locator("#install-button")).toHaveAttribute(
    "href",
    /^itms-services:\/\//,
  );
  await expect(page.locator("#install-status")).toHaveAttribute(
    "data-state",
    /expired|invalid/,
    { timeout: 15000 },
  );
  await expectDisabled(page);
});

test("each of the 44 installation buttons accepts its own valid synthetic signed manifest", async ({
  page,
}) => {
  const privateKey = await fixtureKey(page);
  await page.route("**/api/install/sessions*", (route) =>
    route.fulfill({ json: { enabled: false } }),
  );
  expect(apps.length).toBe(44);
  for (const app of apps) {
    const build = builds.find((item) => item.appId === app.id);
    expect(build?.manifestStatus, app.id).toBe("metadata-read");
    expect(build?.bundleIdentifier, app.id).toBeTruthy();
    expect(build?.bundleVersion, app.id).toBeTruthy();
    const value = payload({
      appId: app.id,
      bundleIdentifier: build!.bundleIdentifier!,
      bundleVersion: build!.bundleVersion!,
    });
    await page.goto(`/install/${app.id}` + fragment(value, privateKey));
    const button = page.locator("#install-button");
    await expect(button, app.id).toHaveAttribute("href", /^itms-services:\/\//);
    await expect(button, app.id).not.toHaveAttribute("aria-disabled", "true");
    const link = new URL((await button.getAttribute("href"))!);
    expect(link.searchParams.get("url"), app.id).toBe(value.manifestUrl);
    expect(link.searchParams.get("action"), app.id).toBe("download-manifest");
    // Never follow the fixture URL or request a real package.
  }
});

test("all 44 apps have an interactive demo that never requests an IPA", async ({
  page,
}) => {
  await page.route("**/api/install/sessions*", (route) =>
    route.fulfill({ json: { enabled: false } }),
  );
  const forbidden: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.pathname.startsWith("/api/install/manifest") ||
      url.pathname.startsWith("/api/install/package") ||
      (url.pathname === "/api/install/sessions" &&
        request.method() !== "GET")
    ) {
      forbidden.push(request.url());
    }
  });
  expect(apps.length).toBe(44);
  for (const app of apps) {
    await page.goto(`/install/${app.id}`);
    await page.getByRole("button", { name: "Установить (демо)" }).click();
    await page.getByRole("button", { name: "Подтвердить демо" }).click();
    await expect(
      page.getByText("Проверка интерфейса пройдена.", { exact: false }),
    ).toBeVisible();
    await expectDisabled(page);
  }
  expect(forbidden).toEqual([]);
});
