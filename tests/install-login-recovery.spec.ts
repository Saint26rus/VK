import { expect, test, type Page } from "@playwright/test";

const email = "owner@fixture.test";
const password = "fixture-only-password";
const account = {
  profile: [{ display_name: "Вымышленный владелец" }],
  orders: [],
  trial: [],
  trialEnabled: false,
  trialEligible: false,
  trialApps: [],
};

async function submitLogin(page: Page) {
  await expect(page.getByLabel("Электронная почта")).toBeEnabled();
  await page.getByLabel("Электронная почта").fill(email);
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
}

function installationResponse(origin: string) {
  const manifest =
    origin + "/api/install/manifest.plist?ticket=" + "A".repeat(43);
  return {
    installUrl:
      "itms-services://?action=download-manifest&url=" +
      encodeURIComponent(manifest),
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  };
}

test("sign-in recovery returns to MAX and prepares only the selected app", async ({
  page,
}) => {
  let signedIn = false;
  let loginCalls = 0;
  let installCalls = 0;
  const requestedOrigins = new Set<string>();
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol)) requestedOrigins.add(url.origin);
  });
  await page.route("**/api/account", async (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({
        action: "login",
        email,
        password,
      });
      loginCalls++;
      signedIn = true;
      await route.fulfill({ json: { ok: true } });
      return;
    }
    await route.fulfill(
      signedIn
        ? { json: account }
        : {
            status: 401,
            json: { code: "SIGN_IN_REQUIRED", signupEnabled: false },
          },
    );
  });
  await page.route("**/api/install/sessions*", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "GET") {
      expect(url.searchParams.get("app")).toBe("max");
      await route.fulfill({
        json: signedIn
          ? { enabled: true }
          : { enabled: false, reason: "SIGN_IN_REQUIRED" },
      });
      return;
    }
    expect(signedIn).toBe(true);
    expect(route.request().postDataJSON()).toEqual({ appId: "max" });
    installCalls++;
    await route.fulfill({ json: installationResponse(url.origin) });
  });

  await page.goto("/install/max");
  const signIn = page.getByRole("link", {
    name: "Войти и проверить доступ",
    exact: true,
  });
  await expect(signIn).toHaveAttribute(
    "href",
    "/account?returnTo=%2Finstall%2Fmax",
  );
  await expect(page.getByRole("main")).toContainText("Safari");
  await expect(page.locator(".install-trial")).toHaveText("Проверка доступа");
  await expect(page.locator(".install-steps li").first()).toContainText(
    "Войти и проверить доступ",
  );
  await expect(
    page.getByRole("link", { name: "Правила установки" }),
  ).toHaveAttribute("href", "/legal/installation");
  await expect(page.getByRole("link", { name: "Помощь" })).toHaveAttribute(
    "href",
    "/help",
  );
  await signIn.click();
  await expect(page).toHaveURL(/\/account(?:\?|$)/);
  await submitLogin(page);
  await expect(page).toHaveURL(/\/install\/max$/);
  const install = page.getByRole("button", {
    name: "Подготовить установку",
    exact: true,
  });
  await expect(install).toBeEnabled();
  await expect(page.locator(".install-steps li").first()).toContainText(
    "Подготовить установку",
  );
  await install.click();
  const installerLink = page.getByRole("link", {
    name: "Установить",
    exact: true,
  });
  await expect(installerLink).toHaveAttribute("href", /^itms-services:\/\//);
  await expect(page.locator(".install-trial")).toHaveText("Ссылка готова");
  await expect(page.locator(".install-steps li").first()).toContainText(
    "Нажмите «Установить»",
  );
  await expect(page.getByRole("main")).not.toContainText(
    "Подготовить установку",
  );
  await expect(page.getByRole("status")).toContainText("Действует до");
  const value = new URL((await installerLink.getAttribute("href"))!);
  const manifest = new URL(value.searchParams.get("url")!);
  expect(manifest.origin).toBe(new URL(page.url()).origin);
  expect(manifest.pathname).toBe("/api/install/manifest.plist");
  expect(loginCalls).toBe(1);
  expect(installCalls).toBe(1);
  expect([...requestedOrigins]).toEqual([new URL(page.url()).origin]);
});

test("an expired session during preparation offers sign-in instead of a dead installer", async ({
  page,
}) => {
  await page.route("**/api/install/sessions*", async (route) => {
    await route.fulfill(
      route.request().method() === "GET"
        ? { json: { enabled: true } }
        : { status: 401, json: { code: "SIGN_IN_REQUIRED" } },
    );
  });
  await page.goto("/install/max");
  await page
    .getByRole("button", { name: "Подготовить установку", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: "Войти и проверить доступ", exact: true }),
  ).toHaveAttribute("href", "/account?returnTo=%2Finstall%2Fmax");
  await expect(page.locator('a[href^="itms-services:"]')).toHaveCount(0);
});

test("a temporary access-check failure can be retried on the installation page", async ({
  page,
}) => {
  let checks = 0;
  await page.route("**/api/install/sessions*", async (route) => {
    expect(route.request().method()).toBe("GET");
    checks++;
    await route.fulfill(
      checks === 1
        ? {
            status: 503,
            json: { enabled: false, reason: "TEMPORARY_UNAVAILABLE" },
          }
        : { json: { enabled: true } },
    );
  });
  await page.goto("/install/max");
  await expect(page.locator(".install-trial")).toHaveText("Ошибка проверки");
  await expect(page.locator(".install-steps")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Проверить ещё раз", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Подготовить установку", exact: true }),
  ).toBeEnabled();
  expect(checks).toBeGreaterThanOrEqual(2);
});

test("an account without an app grant gets account recovery without an install URL", async ({
  page,
}) => {
  await page.route("**/api/install/sessions*", (route) =>
    route.fulfill({
      json: { enabled: false, reason: "ACCESS_UNAVAILABLE" },
    }),
  );
  await page.goto("/install/max");
  await expect(page.getByRole("main")).toContainText(
    "В этом аккаунте нет доступа к приложению.",
  );
  await expect(page.locator(".install-steps")).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText("0 ₽");
  await expect(
    page.getByRole("link", {
      name: "Открыть личный кабинет",
      exact: true,
    }),
  ).toHaveAttribute("href", "/account?returnTo=%2Finstall%2Fmax");
  await expect(page.locator('a[href^="itms-services:"]')).toHaveCount(0);
});

test("returning to the browser rechecks access after sign-in in another tab", async ({
  page,
}) => {
  let signedIn = false;
  await page.route("**/api/install/sessions*", (route) =>
    route.fulfill({
      json: signedIn
        ? { enabled: true }
        : { enabled: false, reason: "SIGN_IN_REQUIRED" },
    }),
  );
  await page.goto("/install/max");
  await expect(
    page.getByRole("link", { name: "Войти и проверить доступ", exact: true }),
  ).toBeVisible();
  signedIn = true;
  await expect
    .poll(async () => {
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      return page
        .getByRole("button", { name: "Подготовить установку", exact: true })
        .count();
    })
    .toBe(1);
  await expect(
    page.getByRole("button", { name: "Подготовить установку", exact: true }),
  ).toBeEnabled();
});

test("an external return target is discarded and never receives a login navigation", async ({
  page,
}) => {
  let signedIn = false;
  const origins = new Set<string>();
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol)) origins.add(url.origin);
  });
  await page.route("**/api/account", async (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({
        action: "login",
        email,
        password,
      });
      signedIn = true;
      await route.fulfill({ json: { ok: true } });
      return;
    }
    await route.fulfill(
      signedIn
        ? { json: account }
        : {
            status: 401,
            json: { code: "SIGN_IN_REQUIRED", signupEnabled: false },
          },
    );
  });
  await page.goto(
    "/account?returnTo=" +
      encodeURIComponent("https://attacker.invalid/escape") +
      "#access_token=ignored-fixture",
  );
  await expect
    .poll(() => new URL(page.url()).search + new URL(page.url()).hash)
    .toBe("");
  await submitLogin(page);
  await expect(
    page.getByText("Вымышленный владелец", { exact: true }),
  ).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/account");
  expect([...origins]).toEqual([new URL(page.url()).origin]);
});
