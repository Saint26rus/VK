import { expect, test } from "@playwright/test";

test("the order reference requested by support fits a narrow account page", async ({
  page,
}) => {
  const id = "a1234567-1234-4321-8000-012345678901";
  await page.setViewportSize({ width: 320, height: 680 });
  await page.route("**/api/account", (route) =>
    route.fulfill({
      json: {
        profile: [],
        orders: [
          {
            id,
            kind: "trial",
            status: "paid",
            created_at: "2026-12-13T00:00:00Z",
            total_minor: 0,
            currency: "RUB",
          },
        ],
        trial: [],
        trialEnabled: false,
      },
    }),
  );
  await page.goto("/account");
  await expect(page.locator(".account-order-id")).toHaveText(id);
  await expect(
    page.locator('.mobile-nav [aria-current="page"]'),
  ).toHaveAttribute("href", "/account");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test("closed demo cannot create accounts or issue cookies", async ({
  request,
  page,
}) => {
  const account = await request.get("/api/account");
  expect(account.status()).toBe(503);
  expect(await account.json()).toEqual({ code: "AUTH_DISABLED" });
  expect(account.headers()["cache-control"]).toContain("no-store");
  expect(account.headers()["set-cookie"]).toBeUndefined();

  const signup = await request.post("/api/account", {
    data: {
      action: "signup",
      email: "fixture@example.invalid",
      password: "fixture-only-password",
    },
  });
  expect(signup.status()).toBe(503);
  expect(signup.headers()["set-cookie"]).toBeUndefined();

  await page.goto("/account");
  await expect(
    page.getByRole("heading", { name: "Личный кабинет" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Войти", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Зарегистрироваться" }),
  ).toBeHidden();
});

test("registration form handles confirmation and then returns to login", async ({
  page,
}) => {
  let signupCalls = 0;
  await page.route("**/api/account", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 401,
        json: { code: "SIGN_IN_REQUIRED", signupEnabled: true },
      });
      return;
    }
    const data = route.request().postDataJSON();
    expect(data.action).toBe("signup");
    expect(data.email).toBe("fixture@example.invalid");
    expect(data.password).toBe("fixture-only-password");
    signupCalls++;
    await route.fulfill({ json: { code: "CHECK_EMAIL" } });
  });

  await page.goto("/account");
  await page.getByRole("button", { name: "Зарегистрироваться" }).click();
  await page.getByLabel("Электронная почта").fill("fixture@example.invalid");
  await page.getByLabel("Пароль").fill("fixture-only-password");
  await page.getByRole("button", { name: "Создать аккаунт" }).click();
  await expect(page.getByRole("status")).toContainText("подтвердите адрес");
  await expect(
    page.getByRole("heading", { name: "Вход", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Пароль")).toHaveValue("");
  expect(signupCalls).toBe(1);
});

test("pilot login does not show registration", async ({ page }) => {
  await page.route("**/api/account", (route) =>
    route.fulfill({
      status: 401,
      json: { code: "SIGN_IN_REQUIRED", signupEnabled: false },
    }),
  );
  await page.goto("/account");
  await expect(
    page.getByRole("button", { name: "Войти", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Зарегистрироваться" }),
  ).toBeHidden();
});

test("retired test checkout cannot initiate a payment", async ({ request }) => {
  const status = await request.get("/api/test-checkout");
  expect(status.status()).toBe(410);
  const create = await request.post("/api/test-checkout", { data: {} });
  expect(create.status()).toBe(410);
});
