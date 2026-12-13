import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { LEGAL_VERSION } from "../src/lib/legal-version";

const id = "a".repeat(32);
const chunkBytes = 8 * 1024 * 1024;
const ticket = "A".repeat(43);
const fixture = {
  name: "My App.ipa",
  mimeType: "application/octet-stream",
  buffer: Buffer.alloc(97, 0x5a),
};

function upload(overrides: Record<string, unknown> = {}) {
  return {
    id,
    fileName: fixture.name,
    size: fixture.buffer.length,
    received: 0,
    status: "uploading",
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    ...overrides,
  };
}

function service(current: unknown = null, authenticated = true) {
  return {
    enabled: true,
    authenticated,
    maxFileBytes: 1_000_000_000,
    chunkBytes,
    retentionMinutes: 60,
    upload: current,
  };
}

function prepared(origin: string, overrides: Record<string, unknown> = {}) {
  return upload({
    status: "ready",
    received: fixture.buffer.length,
    metadata: {
      title: "My Personal App",
      bundleIdentifier: "test.tapli.personal-fixture",
      bundleVersion: "17",
      version: "2.1",
      minimumIos: "15.5",
    },
    installUrl:
      "itms-services://?action=download-manifest&url=" +
      encodeURIComponent(
        origin + "/api/installer/manifest.plist?ticket=" + ticket,
      ),
    ticketExpiresAt: new Date(Date.now() + 600000).toISOString(),
    ...overrides,
  });
}

async function selectAndAccept(page: Page, file = fixture) {
  await page
    .getByLabel("Выбрать IPA-файл", { exact: true })
    .setInputFiles(file);
  await page.getByRole("checkbox").check();
}

const prepareButton = (page: Page) =>
  page.getByRole("button", { name: "Подготовить установку", exact: true });
const installLink = (page: Page) =>
  page.getByRole("link", { name: "Установить", exact: true });

test("anonymous visitors are offered sign-in without uploading a file", async ({
  page,
}) => {
  let mutations = 0;
  await page.route("**/api/installer**", async (route) => {
    if (route.request().method() !== "GET") mutations++;
    await route.fulfill({ json: service(null, false) });
  });
  await page.goto("/installer");
  await expect(
    page.getByRole("link", { name: "Войти и продолжить" }),
  ).toHaveAttribute("href", "/account?returnTo=%2Finstaller");
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  await expect(page.locator('a[href^="itms-services:"]')).toHaveCount(0);
  expect(mutations).toBe(0);
});

test("file selection requires agreement before any preparation request", async ({
  page,
}) => {
  let mutations = 0;
  await page.route("**/api/installer**", async (route) => {
    if (route.request().method() !== "GET") mutations++;
    await route.fulfill({ json: service() });
  });
  await page.goto("/installer");
  await expect(prepareButton(page)).toBeDisabled();
  await page
    .getByLabel("Выбрать IPA-файл", { exact: true })
    .setInputFiles(fixture);
  await expect(page.locator(".installer-dropzone")).toContainText(fixture.name);
  await expect(prepareButton(page)).toBeDisabled();
  await page.getByRole("checkbox").check();
  await expect(prepareButton(page)).toBeEnabled();
  await expect(
    page
      .locator(".installer-consent")
      .getByRole("link", { name: "условия сервиса" }),
  ).toHaveAttribute("href", "/legal/terms");
  await expect(
    page
      .locator(".installer-consent")
      .getByRole("link", { name: "обработкой данных" }),
  ).toHaveAttribute("href", "/legal/privacy");
  expect(mutations).toBe(0);
});

test("an IPA uploads in exact ordered chunks and becomes an explicit install link", async ({
  page,
}) => {
  const buffer = Buffer.alloc(chunkBytes + 29, 0x5a);
  const chosen = { ...fixture, buffer };
  const calls: string[] = [];
  let received = 0;
  let release = () => {};
  const preparationPending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/installer**", async (route) => {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    if (method === "GET") {
      await route.fulfill({ json: service() });
      return;
    }
    calls.push(`${method} ${url.pathname}`);
    if (method === "POST" && url.pathname === "/api/installer") {
      expect(request.postDataJSON()).toEqual({
        fileName: fixture.name,
        size: buffer.length,
        accepted: true,
        termsVersion: LEGAL_VERSION,
      });
      await route.fulfill({
        status: 201,
        json: { upload: upload({ size: buffer.length }) },
      });
      return;
    }
    expect(url.pathname).toBe(`/api/installer/${id}`);
    if (method === "PUT") {
      expect(request.headers()["upload-offset"]).toBe(String(received));
      expect(request.headers()["content-type"]).toBe(
        "application/octet-stream",
      );
      const body = request.postDataBuffer()!;
      const expected = buffer.subarray(
        received,
        Math.min(buffer.length, received + chunkBytes),
      );
      expect(body.length).toBe(expected.length);
      expect(createHash("sha256").update(body).digest("hex")).toBe(
        createHash("sha256").update(expected).digest("hex"),
      );
      received += body.length;
      await route.fulfill({
        json: { upload: upload({ size: buffer.length, received }) },
      });
      return;
    }
    expect(method).toBe("POST");
    expect(request.postDataJSON()).toEqual({});
    await preparationPending;
    await route.fulfill({
      json: { upload: prepared(url.origin, { size: buffer.length, received }) },
    });
  });

  await page.goto("/installer");
  await selectAndAccept(page, chosen);
  await prepareButton(page).click();
  await expect.poll(() => calls.length).toBe(4);
  await expect(
    page.getByRole("button", { name: "Готовим установку…", exact: true }),
  ).toBeDisabled();
  await expect(page.locator('a[href^="itms-services:"]')).toHaveCount(0);
  release();
  await expect(installLink(page)).toHaveAttribute(
    "href",
    /^itms-services:\/\//,
  );
  await expect(page.locator(".installer-uploaded")).toContainText(
    "My Personal App",
  );
  await expect(page.locator(".installer-uploaded")).toContainText("Версия 2.1");
  const href = new URL((await installLink(page).getAttribute("href"))!);
  const manifest = new URL(href.searchParams.get("url")!);
  expect(manifest.origin).toBe(new URL(page.url()).origin);
  expect(manifest.pathname).toBe("/api/installer/manifest.plist");
  expect(manifest.searchParams.get("ticket")).toBe(ticket);
  expect(calls).toEqual([
    "POST /api/installer",
    `PUT /api/installer/${id}`,
    `PUT /api/installer/${id}`,
    `POST /api/installer/${id}`,
  ]);
  expect(page.url()).toMatch(/\/installer$/);
});

test("deleting a prepared upload removes its installation link", async ({
  page,
}) => {
  let deleted = 0;
  await page.route("**/api/installer**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "GET") {
      await route.fulfill({ json: service(prepared(url.origin)) });
      return;
    }
    expect(route.request().method()).toBe("DELETE");
    expect(url.pathname).toBe(`/api/installer/${id}`);
    deleted++;
    await route.fulfill({ json: { deleted: true } });
  });
  await page.goto("/installer");
  await expect(installLink(page)).toBeVisible();
  await page.getByRole("button", { name: "Удалить загруженный файл" }).click();
  await expect(page.locator('a[href^="itms-services:"]')).toHaveCount(0);
  await expect(
    page.getByLabel("Выбрать IPA-файл", { exact: true }),
  ).toBeAttached();
  await expect(prepareButton(page)).toBeDisabled();
  await expect(page.locator(".installer-feedback")).toContainText(
    "Файл удалён",
  );
  expect(deleted).toBe(1);
});

test("an upload can be stopped without preparing a link and its partial file can be deleted", async ({
  page,
}) => {
  let chunkStarted = false;
  let preparations = 0;
  let deletions = 0;
  let releaseChunk = () => {};
  const pendingChunk = new Promise<void>((resolve) => {
    releaseChunk = resolve;
  });
  await page.route("**/api/installer**", async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (request.method() === "GET") {
      await route.fulfill({ json: service() });
      return;
    }
    if (request.method() === "POST" && pathname === "/api/installer") {
      await route.fulfill({ status: 201, json: { upload: upload() } });
      return;
    }
    expect(pathname).toBe(`/api/installer/${id}`);
    if (request.method() === "PUT") {
      chunkStarted = true;
      await pendingChunk;
      // The browser has aborted this intercepted fetch by the time it is released.
      await route.abort("aborted").catch(() => undefined);
      return;
    }
    if (request.method() === "DELETE") {
      deletions++;
      await route.fulfill({ json: { deleted: true } });
      return;
    }
    preparations++;
    await route.fulfill({ status: 409, json: { code: "UPLOAD_INCOMPLETE" } });
  });

  await page.goto("/installer");
  await selectAndAccept(page);
  await prepareButton(page).click();
  await expect.poll(() => chunkStarted).toBe(true);
  await page
    .getByRole("button", { name: "Остановить загрузку", exact: true })
    .click();
  releaseChunk();
  await expect(page.locator(".installer-feedback")).toContainText(
    "Загрузка остановлена",
  );
  await expect(
    page.getByRole("button", { name: "Остановить загрузку", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('a[href^="itms-services:"]')).toHaveCount(0);
  const remove = page.getByRole("button", { name: "Удалить загруженный файл" });
  await expect(remove).toBeEnabled();
  await remove.click();
  await expect(
    page.getByLabel("Выбрать IPA-файл", { exact: true }),
  ).toBeAttached();
  await expect(prepareButton(page)).toBeDisabled();
  expect(preparations).toBe(0);
  expect(deletions).toBe(1);
});

test("deleting an already expired server file clears the stale local upload", async ({
  page,
}) => {
  let deletions = 0;
  let starts = 0;
  await page.route("**/api/installer**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET") {
      await route.fulfill({
        json: service(
          prepared(url.origin, {
            expiresAt: new Date(Date.now() - 1000).toISOString(),
          }),
        ),
      });
      return;
    }
    if (request.method() === "DELETE") {
      expect(url.pathname).toBe(`/api/installer/${id}`);
      deletions++;
      await route.fulfill({ status: 404, json: { code: "UPLOAD_NOT_FOUND" } });
      return;
    }
    starts++;
    await route.fulfill({
      status: 500,
      json: { code: "INSTALLER_UNAVAILABLE" },
    });
  });

  await page.goto("/installer");
  await expect(page.locator(".installer-workspace")).toContainText(
    "Время хранения истекло",
  );
  await page.getByRole("button", { name: "Удалить загруженный файл" }).click();
  await expect(
    page.getByLabel("Выбрать IPA-файл", { exact: true }),
  ).toBeAttached();
  await expect(page.locator(".installer-uploaded")).toHaveCount(0);
  await expect(page.locator(".installer-feedback")).toContainText(
    "Можно загрузить новый файл",
  );
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await selectAndAccept(page);
  await expect(prepareButton(page)).toBeEnabled();
  await expect(page.locator('a[href^="itms-services:"]')).toHaveCount(0);
  expect(deletions).toBe(1);
  expect(starts).toBe(0);
});

test("an expired ticket is prepared again without uploading the file again", async ({
  page,
}) => {
  let preparations = 0;
  await page.route("**/api/installer**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: service(
          prepared(url.origin, {
            ticketExpiresAt: new Date(Date.now() + 3500).toISOString(),
          }),
        ),
      });
      return;
    }
    expect(route.request().method()).toBe("POST");
    expect(url.pathname).toBe(`/api/installer/${id}`);
    expect(route.request().postDataJSON()).toEqual({});
    preparations++;
    await route.fulfill({ json: { upload: prepared(url.origin) } });
  });
  await page.goto("/installer");
  await expect(installLink(page)).toBeVisible();
  await expect(prepareButton(page)).toBeEnabled({ timeout: 10000 });
  await expect(page.locator('a[href^="itms-services:"]')).toHaveCount(0);
  await prepareButton(page).click();
  await expect(installLink(page)).toBeVisible();
  expect(preparations).toBe(1);
});

test("an expired file cannot be installed or silently uploaded again", async ({
  page,
}) => {
  let mutations = 0;
  await page.route("**/api/installer**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") mutations++;
    await route.fulfill({
      json: service(
        prepared(url.origin, {
          expiresAt: new Date(Date.now() - 1000).toISOString(),
        }),
      ),
    });
  });
  await page.goto("/installer");
  await expect(page.locator(".installer-workspace")).toContainText(
    "Время хранения истекло",
  );
  await expect(page.locator('a[href^="itms-services:"]')).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Удалить загруженный файл" }),
  ).toBeEnabled();
  expect(mutations).toBe(0);
});

test("a failed IPA preparation cannot leave a working installation link", async ({
  page,
}) => {
  await page.route("**/api/installer**", async (route) => {
    const method = route.request().method();
    const pathname = new URL(route.request().url()).pathname;
    if (method === "GET") await route.fulfill({ json: service() });
    else if (method === "POST" && pathname === "/api/installer")
      await route.fulfill({ status: 201, json: { upload: upload() } });
    else if (method === "PUT")
      await route.fulfill({
        json: { upload: upload({ received: fixture.buffer.length }) },
      });
    else await route.fulfill({ status: 422, json: { code: "IPA_INVALID" } });
  });
  await page.goto("/installer");
  await selectAndAccept(page);
  await prepareButton(page).click();
  await expect(page.locator(".installer-feedback")).toContainText(
    /Не удалось|Не получилось/,
  );
  await expect(page.locator('a[href^="itms-services:"]')).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Удалить загруженный файл" }),
  ).toBeEnabled();
});

test("a foreign manifest returned during preparation is never exposed as an install button", async ({
  page,
}) => {
  await page.route("**/api/installer**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "GET") {
      const current = prepared(url.origin);
      delete (current as Record<string, unknown>).installUrl;
      delete (current as Record<string, unknown>).ticketExpiresAt;
      await route.fulfill({ json: service(current) });
      return;
    }
    expect(route.request().method()).toBe("POST");
    const evil = prepared("https://example.com");
    await route.fulfill({ json: { upload: evil } });
  });
  await page.goto("/installer");
  await prepareButton(page).click();
  await expect(page.locator(".installer-feedback")).toContainText(
    /Не удалось|Не получилось/,
  );
  await expect(page.locator('a[href^="itms-services:"]')).toHaveCount(0);
  await expect(prepareButton(page)).toBeEnabled();
});

test("file limits are checked before a private upload is created", async ({
  page,
}) => {
  let mutations = 0;
  await page.route("**/api/installer**", async (route) => {
    if (route.request().method() !== "GET") mutations++;
    await route.fulfill({ json: { ...service(), maxFileBytes: 80 } });
  });
  await page.goto("/installer");
  await page
    .getByLabel("Выбрать IPA-файл", { exact: true })
    .setInputFiles(fixture);
  await page.getByRole("checkbox").check();
  await expect(page.locator(".installer-feedback")).toContainText(
    "превышает допустимый размер",
  );
  await expect(prepareButton(page)).toBeDisabled();
  expect(mutations).toBe(0);
});

test("mobile installer keeps controls within a 375px viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route("**/api/installer**", (route) =>
    route.fulfill({ json: service() }),
  );
  await page.goto("/installer");
  await expect(prepareButton(page)).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  const mobileNav = page.getByRole("navigation", {
    name: "Мобильная навигация",
  });
  await expect(
    mobileNav.getByRole("link", { name: "Установщик", exact: true }),
  ).toHaveAttribute("href", "/installer");
});
