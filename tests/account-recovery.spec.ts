import { expect, test } from "@playwright/test";

test("password recovery returns from email to a clean URL and requires matching new passwords", async ({
  page,
}) => {
  let ready = false;
  let updates = 0;
  const actions: string[] = [];
  await page.route("**/api/account", (route) =>
    route.fulfill({
      status: 401,
      json: { code: "SIGN_IN_REQUIRED", signupEnabled: true },
    }),
  );
  await page.route("**/api/account/recovery", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { enabled: true, ready } });
      return;
    }
    const body = route.request().postDataJSON();
    actions.push(body.action);
    if (body.action === "recover") {
      expect(body).toEqual({ action: "recover", email: "buyer@example.com" });
      await route.fulfill({ json: { code: "RECOVERY_EMAIL_SENT" } });
    } else if (body.action === "exchange") {
      expect(body.code).toBe("fixture-provider-single-use-code");
      expect(new URL(page.url()).search).toBe("");
      ready = true;
      await route.fulfill({ json: { ready: true } });
    } else if (body.action === "reset_password") {
      expect(body).toEqual({
        action: "reset_password",
        password: "new-fixture-password",
      });
      updates++;
      ready = false;
      await route.fulfill({ json: { code: "PASSWORD_UPDATED" } });
    }
  });
  await page.goto("/account");
  await page
    .getByRole("button", { name: "Забыли пароль?", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Восстановление пароля", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Электронная почта").fill("buyer@example.com");
  await expect(page.getByLabel("Пароль", { exact: true })).toHaveCount(0);
  await page
    .getByRole("button", { name: "Отправить письмо", exact: true })
    .click();
  await expect(
    page.getByText(/Если аккаунт с этой почтой существует/),
  ).toBeVisible();
  await page.goto(
    "/account?code=fixture-provider-single-use-code#access_token=ignored",
  );
  await expect(
    page.getByRole("heading", { name: "Новый пароль", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/account$/);
  await page
    .getByLabel("Новый пароль", { exact: true })
    .fill("new-fixture-password");
  await page
    .getByLabel("Повторите новый пароль", { exact: true })
    .fill("different-fixture-password");
  await page
    .getByRole("button", { name: "Сохранить новый пароль", exact: true })
    .click();
  await expect(
    page.getByText("Пароли не совпадают.", { exact: true }),
  ).toBeVisible();
  expect(updates).toBe(0);
  await page
    .getByLabel("Повторите новый пароль", { exact: true })
    .fill("new-fixture-password");
  await page
    .getByRole("button", { name: "Сохранить новый пароль", exact: true })
    .click();
  await expect(
    page.getByText("Пароль изменён. Войдите с новым паролем.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Войти", exact: true }),
  ).toBeVisible();
  expect(actions).toEqual(["recover", "exchange", "reset_password"]);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "fixture",
  );
});

test("an email confirmation callback explains sign-in and never accepts fragment credentials", async ({
  page,
}) => {
  let exchanges = 0;
  await page.route("**/api/account", (route) =>
    route.fulfill({
      status: 401,
      json: { code: "SIGN_IN_REQUIRED", signupEnabled: true },
    }),
  );
  await page.route("**/api/account/recovery", async (route) => {
    if (route.request().method() === "POST") {
      exchanges++;
      await route.fulfill({ status: 400, json: { code: "NO_RECOVERY_FLOW" } });
    } else await route.fulfill({ json: { enabled: true, ready: false } });
  });
  await page.goto("/account?code=fixture-email-confirmation-code");
  await expect(
    page.getByText(/После подтверждения почты войдите с паролем/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Войти", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/account$/);
  expect(exchanges).toBe(1);
  await page.goto(
    "/account#access_token=fixture-untrusted-token&refresh_token=fixture-refresh&type=recovery",
  );
  await expect(
    page.getByRole("button", { name: "Войти", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/account$/);
  expect(exchanges).toBe(1);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "fixture",
  );
});
