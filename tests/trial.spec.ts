import { expect, test } from "@playwright/test";

const appId = "11111111-1111-4111-8111-111111111111";
const itemId = "22222222-2222-4222-8222-222222222222";
const app = {
  app_id: appId,
  name: "Тестовое разрешённое приложение",
  terms_version: "test-v1",
};

test("old demo data cannot use the real free entitlement", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "applo.demo-orders.v1",
      JSON.stringify([{ id: "DEMO-TRIAL-OLD" }]),
    );
    localStorage.setItem("tapli.trial.v1", JSON.stringify({ appId: "rutube" }));
  });
  await page.route("**/api/account", (route) =>
    route.fulfill({
      json: {
        profile: [],
        orders: [],
        trial: [],
        trialEnabled: false,
        trialApps: [],
      },
    }),
  );
  for (const path of [
    "/trial",
    "/orders/DEMO-TRIAL-OLD",
    "/guide/DEMO-TRIAL-OLD/rutube",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/account$/);
    await expect(
      page.getByText("Бесплатное право ещё не использовано."),
    ).toBeVisible();
    await expect(page.getByText("У вас пока нет заказов.")).toBeVisible();
    await expect(page.getByText("Пробный выбор уже сделан")).toHaveCount(0);
    expect(
      await page.evaluate(() => localStorage.getItem("tapli.trial.v1")),
    ).toBeNull();
  }
});

test("main navigation and free offer lead to the real sign-in", async ({
  page,
}) => {
  await page.route("**/api/account", (route) =>
    route.fulfill({
      status: 401,
      json: { code: "SIGN_IN_REQUIRED", signupEnabled: true },
    }),
  );
  await page.goto("/");
  await page
    .getByRole("link", { name: "Выбрать бесплатно", exact: true })
    .click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(
    page.getByRole("heading", { name: "Личный кабинет" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Вход", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".site-header")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Личный кабинет", exact: true }),
  ).toBeVisible();
});

test("approved choices come from server, acknowledgement is required and server state persists", async ({
  page,
}) => {
  let claimed = false;
  let calls = 0;
  await page.route("**/api/account", async (route) => {
    if (route.request().method() === "POST") {
      calls++;
      expect(route.request().postDataJSON()).toEqual({
        action: "claim_trial",
        appId,
        termsVersion: "test-v1",
        accepted: true,
      });
      claimed = true;
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({
      json: {
        profile: [],
        orders: [],
        trialEnabled: true,
        trialApps: [app],
        trial: claimed
          ? [
              {
                app_id: appId,
                order_item_id: itemId,
                claimed_at: "2026-12-08T00:00:00Z",
              },
            ]
          : [],
      },
    });
  });
  await page.goto("/account");
  const button = page.getByRole("button", {
    name: "Получить бесплатно",
    exact: true,
  });
  await expect(button).toBeDisabled();
  await page.getByRole("checkbox").check();
  await expect(button).toBeEnabled();
  await button.click();
  await expect(
    page.getByText("Бесплатное право уже использовано."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Скачать разрешённый IPA" }),
  ).toHaveAttribute("href", "/api/account?download=" + itemId);
  await page.reload();
  await expect(button).toHaveCount(0);
  await expect(
    page.getByText("Бесплатное право уже использовано."),
  ).toBeVisible();
  expect(calls).toBe(1);
});

test("live trial endpoint fails closed for an unconfigured service", async ({
  request,
}) => {
  const response = await request.post("/api/trial", {
    data: {
      appId: "snapchat",
      firstPurchase: true,
      amount: 0,
      entitlement: true,
    },
  });
  expect(response.status()).toBe(503);
});

test("a previous paid purchase blocks the free offer", async ({ page }) => {
  await page.route("**/api/account", (route) =>
    route.fulfill({
      json: {
        profile: [],
        orders: [],
        trial: [],
        trialEnabled: true,
        trialEligible: false,
        trialApps: [app],
      },
    }),
  );
  await page.goto("/account");
  await expect(
    page.getByText("Бесплатная проба доступна только до первой покупки."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Получить бесплатно", exact: true }),
  ).toHaveCount(0);
});

test("pilot download is separate from the free claim and not shown to other accounts", async ({
  page,
}) => {
  let pilot = true;
  await page.route("**/api/account", (route) =>
    route.fulfill({
      json: {
        profile: [],
        orders: [],
        trial: [],
        trialEnabled: false,
        trialEligible: true,
        pilotDownload: pilot,
      },
    }),
  );
  await page.goto("/account");
  const link = page.getByRole("link", { name: "Скачать тестовый файл" });
  await expect(link).toHaveAttribute("href", "/api/account?test_download=1");
  await expect(
    page.getByText("Бесплатное право ещё не использовано."),
  ).toBeVisible();
  await expect(page.getByText("У вас пока нет заказов.")).toBeVisible();
  pilot = false;
  await page.reload();
  await expect(
    page.getByText("Бесплатное право ещё не использовано."),
  ).toBeVisible();
  await expect(link).toHaveCount(0);
});

test("test file cannot be downloaded while the account service is disabled", async ({
  request,
}) => {
  const response = await request.get("/api/account?test_download=1");
  expect(response.status()).toBe(503);
  expect(response.headers()["cache-control"]).toContain("no-store");
});

test("pilot download errors stay in the account instead of saving JSON", async ({
  page,
}) => {
  await page.route("**/api/account", (route) =>
    route.fulfill({
      json: {
        profile: [],
        orders: [],
        trial: [],
        trialEnabled: false,
        pilotDownload: true,
      },
    }),
  );
  await page.route("**/api/account?test_download=1", (route) =>
    route.fulfill({ status: 404, json: { code: "PILOT_UNAVAILABLE" } }),
  );
  await page.goto("/account");
  await page.getByRole("link", { name: "Скачать тестовый файл" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Не удалось скачать тестовый файл. Попробуйте ещё раз.",
  );
  await expect(page).toHaveURL(/\/account$/);
});

test("pilot download saves a text file rather than an account JSON response", async ({
  page,
}) => {
  await page.route("**/api/account", (route) =>
    route.fulfill({
      json: {
        profile: [],
        orders: [],
        trial: [],
        trialEnabled: false,
        pilotDownload: true,
      },
    }),
  );
  await page.route("**/api/account?test_download=1", (route) =>
    route.fulfill({ contentType: "text/plain", body: "A".repeat(85) }),
  );
  await page.goto("/account");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Скачать тестовый файл" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("tapli-test.txt");
  await expect(page).toHaveURL(/\/account$/);
});

test("installer prepares a scoped manifest link for an entitled account", async ({
  page,
}) => {
  await page.route("**/api/account", (route) =>
    route.fulfill({
      json: {
        profile: [],
        orders: [],
        trialEnabled: true,
        otaEnabled: true,
        trial: [{ app_id: appId, order_item_id: itemId }],
      },
    }),
  );
  await page.route("**/api/install/sessions", (route) => {
    expect(route.request().postDataJSON()).toEqual({ itemId });
    const origin = new URL(route.request().url()).origin;
    return route.fulfill({
      json: {
        installUrl:
          "itms-services://?action=download-manifest&url=" +
          encodeURIComponent(
            origin + "/api/install/manifest.plist?ticket=" + "A".repeat(43),
          ),
        expiresAt: new Date(Date.now() + 600000).toISOString(),
      },
    });
  });
  await page.goto("/account");
  await page.getByRole("button", { name: "Подготовить установку" }).click();
  await expect(
    page.getByRole("link", { name: "Установить", exact: true }),
  ).toHaveAttribute(
    "href",
    /^itms-services:\/\/\?action=download-manifest&url=/,
  );
});

test("installer hides unavailable link after server rejects entitlement", async ({
  page,
}) => {
  await page.route("**/api/account", (route) =>
    route.fulfill({
      json: {
        profile: [],
        orders: [],
        trialEnabled: true,
        otaEnabled: true,
        trial: [{ app_id: appId, order_item_id: itemId }],
      },
    }),
  );
  await page.route("**/api/install/sessions", (route) =>
    route.fulfill({ status: 404, json: { code: "INSTALLATION_UNAVAILABLE" } }),
  );
  await page.goto("/account");
  await page.getByRole("button", { name: "Подготовить установку" }).click();
  await expect(
    page.getByRole("link", { name: "Установить", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText(
    "Установка пока недоступна",
  );
});
