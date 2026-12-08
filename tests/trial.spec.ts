import { expect, test, type Page } from "@playwright/test";
import { findApp, money } from "../src/lib/catalog";

const acknowledgement =
  "Понимаю, что это пробный демозаказ без реальной установки.";

async function addToCart(page: Page, appId: string, count: number) {
  await page.goto(`/apps/${appId}`);
  await page
    .getByRole("button", { name: "Добавить в заказ", exact: true })
    .click();
  await expect(
    page.getByRole("link", {
      name: `Заказ, приложений: ${count}`,
      exact: true,
    }),
  ).toBeVisible();
}

async function claimTrial(page: Page, appName: string) {
  await page.goto("/trial");
  await page
    .getByRole("button", { name: `Выбрать ${appName} бесплатно`, exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: acknowledgement, exact: true })
    .check();
  await page
    .getByRole("button", { name: "Оформить пробный демозаказ", exact: true })
    .click();
  await expect(page).toHaveURL(/\/orders\/DEMO-[a-zA-Z0-9-]+$/);
  await expect(
    page.getByText("Бесплатно · 0 ₽", { exact: true }),
  ).toBeVisible();
  return page.url();
}

test("a free trial requires a choice and acknowledgement, supports switching, and never starts payment", async ({
  page,
}) => {
  const paymentRequests: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      ["/api/checkout", "/api/trial"].includes(new URL(request.url()).pathname)
    )
      paymentRequests.push(request.url());
  });
  await page.goto("/trial");
  const submit = page.getByRole("button", {
    name: "Оформить пробный демозаказ",
    exact: true,
  });
  const summary = page.locator(".trial-summary");
  const check = page.getByRole("checkbox", {
    name: acknowledgement,
    exact: true,
  });
  await expect(submit).toBeDisabled();
  await expect(summary.locator(".trial-summary-price")).toHaveText("0 ₽");
  await expect(page.locator('input[autocomplete^="cc-"]')).toHaveCount(0);

  await check.check();
  await expect(submit).toBeDisabled();
  await check.uncheck();
  const snapchat = page.getByRole("button", {
    name: "Выбрать Snapchat бесплатно",
    exact: true,
  });
  const rutube = page.getByRole("button", {
    name: "Выбрать RUTUBE бесплатно",
    exact: true,
  });
  await snapchat.click();
  await expect(snapchat).toHaveAttribute("aria-pressed", "true");
  await expect(submit).toBeDisabled();
  await rutube.click();
  await expect(rutube).toHaveAttribute("aria-pressed", "true");
  await expect(snapchat).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('.trial-option[aria-pressed="true"]')).toHaveCount(
    1,
  );
  await expect(summary).toContainText("RUTUBE");
  await expect(summary).not.toContainText("Snapchat");
  await check.check();
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page).toHaveURL(/\/orders\/DEMO-[a-zA-Z0-9-]+$/);
  const order = page
    .locator(".saved-order")
    .filter({ hasText: "Пробный демозаказ" });
  await expect(order).toBeVisible();
  await expect(
    order.getByText("Бесплатно · 0 ₽", { exact: true }),
  ).toBeVisible();
  await expect(order.locator(".saved-app")).toHaveCount(1);
  await expect(order.locator(".saved-app")).toContainText("RUTUBE");
  expect(paymentRequests).toEqual([]);
});

test("claiming a trial removes only that app from an existing cart", async ({
  page,
}) => {
  await addToCart(page, "snapchat", 1);
  await addToCart(page, "rutube", 2);
  await claimTrial(page, "Snapchat");
  await expect(
    page.getByRole("link", { name: "Заказ, приложений: 1", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Заказ, приложений: 1", exact: true })
    .click();
  await expect(page.locator(".order-line")).toHaveCount(1);
  await expect(page.locator(".order-line")).toContainText("RUTUBE");
  await expect(page.locator(".order-line")).not.toContainText("Snapchat");
  await expect(page.locator(".summary-total")).toHaveText(
    `Сумма заказа${money(findApp("rutube")!.price)}`,
  );
  await page.reload();
  await expect(page.locator(".order-line")).toHaveCount(1);
  await expect(page.locator(".order-line")).toContainText("RUTUBE");
});

test("a claimed trial stays used after reload and is recovered from the saved order", async ({
  page,
}) => {
  const orderUrl = await claimTrial(page, "Snapchat");
  const orderId = new URL(orderUrl).pathname.split("/").at(-1)!;
  await page.goto("/trial");
  await expect(
    page.getByRole("heading", {
      name: "Пробный выбор уже сделан",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".trial-option")).toHaveCount(0);
  await expect(page.locator(".trial-used-banner")).toContainText("Snapchat");
  await expect(
    page.getByRole("link", { name: "Продолжить инструкцию", exact: true }),
  ).toHaveAttribute("href", `/guide/${orderId}/snapchat`);
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Пробный выбор уже сделан",
      exact: true,
    }),
  ).toBeVisible();

  // An older saved trial order must still consume the preview offer if its new marker is missing.
  await page.evaluate(() => localStorage.removeItem("tapli.trial.v1"));
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Пробный выбор уже сделан",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".trial-option")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Продолжить инструкцию", exact: true }),
  ).toHaveAttribute("href", `/guide/${orderId}/snapchat`);
  await page.goto("/orders");
  await expect(
    page.locator(".saved-order").filter({ hasText: "Пробный демозаказ" }),
  ).toHaveCount(1);
});

test("trial instruction progress survives reload and returning through the used offer", async ({
  page,
}) => {
  await claimTrial(page, "Snapchat");
  await page.getByRole("link", { name: "К инструкции", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "Проверьте условия",
      level: 1,
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Далее", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "Следуйте инструкции",
      level: 1,
      exact: true,
    }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Следуйте инструкции",
      level: 1,
      exact: true,
    }),
  ).toBeVisible();
  await page.goto("/trial");
  await page
    .getByRole("link", { name: "Продолжить инструкцию", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Следуйте инструкции",
      level: 1,
      exact: true,
    }),
  ).toBeVisible();
});

test("a regular demo order does not consume the free trial choice", async ({
  page,
}) => {
  await addToCart(page, "rutube", 1);
  await page
    .getByRole("link", { name: "Заказ, приложений: 1", exact: true })
    .click();
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Создать демозаказ", exact: true })
    .click();
  await expect(page).toHaveURL(/\/orders\/DEMO-[a-zA-Z0-9-]+$/);
  await claimTrial(page, "Snapchat");
  await page.goto("/orders");
  await expect(page.locator(".saved-order")).toHaveCount(2);
  await expect(
    page.locator(".saved-order").filter({ hasText: "Пробный демозаказ" }),
  ).toHaveCount(1);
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

test("trial choice, selected summary and used state fit the mobile viewport", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "mobile",
    "Mobile trial layout verification",
  );
  const noOverflow = async () => {
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      )
      .toBe(true);
  };
  await page.goto("/trial");
  await expect(
    page.getByRole("button", {
      name: "Выбрать Snapchat бесплатно",
      exact: true,
    }),
  ).toBeVisible();
  await noOverflow();
  await page
    .getByRole("button", { name: "Выбрать Snapchat бесплатно", exact: true })
    .click();
  await page.locator(".trial-summary").scrollIntoViewIfNeeded();
  await expect(page.locator(".trial-summary")).toContainText("Snapchat");
  await noOverflow();
  await page
    .getByRole("checkbox", { name: acknowledgement, exact: true })
    .check();
  await page
    .getByRole("button", { name: "Оформить пробный демозаказ", exact: true })
    .click();
  await expect(page).toHaveURL(/\/orders\/DEMO-[a-zA-Z0-9-]+$/);
  await page.goto("/trial");
  await expect(
    page.getByRole("heading", {
      name: "Пробный выбор уже сделан",
      exact: true,
    }),
  ).toBeVisible();
  await noOverflow();
});
