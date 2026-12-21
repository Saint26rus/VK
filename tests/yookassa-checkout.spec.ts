import { expect, test, type Page } from "@playwright/test";
import { LEGAL_VERSION } from "../src/lib/legal-version";

const id = "20262bb7-b8a3-4ba0-9dbb-41a5c280d6ab";
const open = {
  enabled: true,
  provider: "yookassa",
  providerConfigured: true,
  pipelineConnected: true,
  code: "OK",
};
const app = "max";
const cartKey = "applo.cart.v1";
const pay = (page: Page) =>
  page.getByRole("button", { name: "Оплатить 299 ₽", exact: true });

async function selectApps(page: Page, ids = [app]) {
  await page.addInitScript(
    ({ key, ids }) => {
      if (location.pathname === "/checkout" && !localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify(ids));
    },
    { key: cartKey, ids },
  );
}

test("checkout recalculates both installation prices for a saved cart", async ({
  page,
}) => {
  await selectApps(page, ["snapchat", "max"]);
  const commands: Record<string, unknown>[] = [];
  await page.route("**/api/checkout", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: open });
    commands.push(route.request().postDataJSON());
    return route.fulfill({ status: 409, json: { code: "UNAVAILABLE" } });
  });
  await page.goto("/checkout");
  const lines = page.locator(".order-line");
  await expect(lines.filter({ hasText: "Snapchat" })).toContainText("199 ₽");
  await expect(lines.filter({ hasText: "MAX" })).toContainText("299 ₽");
  await expect(page.locator(".summary-total")).toContainText("498 ₽");
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Оплатить 498 ₽", exact: true })
    .click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "Заказ недоступен",
  );
  expect(commands).toEqual([
    expect.objectContaining({ appIds: ["max", "snapchat"], totalMinor: 49800 }),
  ]);
});

test("YooKassa checkout waits for consent and retries one server command after a network error", async ({
  page,
}) => {
  await selectApps(page);
  const commands: Record<string, unknown>[] = [];
  await page.route("**/api/checkout", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: open });
    commands.push(route.request().postDataJSON());
    if (commands.length === 1) return route.abort();
    return route.fulfill({ status: 409, json: { code: "UNAVAILABLE" } });
  });
  await page.goto("/checkout");
  await expect(pay(page)).toBeDisabled();
  expect(commands).toHaveLength(0);
  await page.getByRole("checkbox").check();
  await pay(page).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "Не удалось открыть оплату",
  );
  await page.reload();
  await page.getByRole("checkbox").check();
  await pay(page).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "Заказ недоступен",
  );
  await expect(pay(page)).toBeDisabled();
  expect(commands).toHaveLength(2);
  expect(commands[0]).toEqual({
    appIds: [app],
    totalMinor: 29900,
    idempotencyKey: expect.stringMatching(/^[\da-f-]{36}$/i),
    termsVersion: LEGAL_VERSION,
  });
  expect(commands[1]).toEqual(commands[0]);
});

test("YooKassa authentication, invalid payment URLs and a valid hosted redirect", async ({
  page,
}) => {
  await selectApps(page);
  let count = 0;
  const target = "https://yoomoney.ru/checkout/fixture";
  await page.route("https://yoomoney.ru/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<p>Hosted checkout</p>",
    }),
  );
  await page.route("**/api/checkout", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: open });
    count++;
    if (count === 1) return route.fulfill({ status: 401, json: {} });
    return route.fulfill({
      json: {
        orderId: id,
        status: "pending_payment",
        confirmationUrl:
          count === 2 ? "https://yoomoney.ru@wrong.invalid/" : target,
      },
    });
  });
  await page.goto("/checkout");
  await page.getByRole("checkbox").check();
  await pay(page).click();
  await expect(
    page.getByRole("link", { name: "Войти в аккаунт", exact: true }),
  ).toHaveAttribute("href", "/account?returnTo=%2Fcheckout");
  await page.reload();
  await page.getByRole("checkbox").check();
  await pay(page).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "Не удалось открыть оплату",
  );
  await expect(page).toHaveURL(/\/checkout$/);
  await pay(page).click();
  await expect(page).toHaveURL(target);
});

test("payment return ignores query claims, verifies account binding and allows manual refresh with an empty cart", async ({
  page,
}) => {
  let checks = 0;
  await page.route("**/api/checkout?order=*", (route) => {
    expect(route.request().method()).toBe("GET");
    expect(new URL(route.request().url()).search).toBe("?order=" + id);
    checks++;
    return route.fulfill({
      json: {
        orderId: checks === 1 ? "40462bb7-b8a3-4ba0-9dbb-41a5c280d6ab" : id,
        status: checks === 2 ? "pending_payment" : "paid",
      },
    });
  });
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto("/checkout?order=" + id + "&status=paid");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Не удалось проверить оплату",
  );
  const check = page.getByRole("button", { name: "Проверить статус" });
  await check.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Ждём подтверждения оплаты",
  );
  await check.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Оплата подтверждена",
  );
  await expect(page.locator("main a[href='/account']")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  expect(checks).toBe(3);
  await page.goto("/checkout?order=" + id + "&order=" + id);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Заказ не найден",
  );
  expect(checks).toBe(3);
});

test("return displays delivery issues or refund status and never prompts the buyer to pay again", async ({
  page,
}) => {
  let response = { orderId: id, status: "paid", requiresAttention: true };
  await page.route("**/api/checkout?order=*", (route) =>
    route.fulfill({ json: response }),
  );
  await page.goto("/checkout?order=" + id);
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("Оплата прошла, нужна помощь с установкой");
  await expect(page.locator("main a[href^='mailto:']")).toBeVisible();
  for (const [status, text] of [
    ["partially_refunded", "Часть суммы возвращена"],
    ["refunded", "Деньги возвращены"],
  ]) {
    response = { orderId: id, status, requiresAttention: false };
    await page.reload();
    await expect(title).toHaveText(text);
    await expect(page.locator("main")).toContainText(id);
    await expect(page.getByRole("button", { name: /^Оплатить/ })).toHaveCount(
      0,
    );
  }
});
