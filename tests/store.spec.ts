import { expect, test, type Page } from "@playwright/test";

async function addApp(page: Page, id: string, count: number) {
  await page.goto(`/apps/${id}`);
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

async function demoOrder(page: Page) {
  await addApp(page, "sber", 1);
  await page
    .getByRole("link", { name: "Заказ, приложений: 1", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Ваш заказ", exact: true }),
  ).toBeVisible();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Создать демозаказ" }).click();
  await expect(page).toHaveURL(/\/orders\/DEMO-[a-zA-Z0-9-]+$/);
}

test("search keeps keyboard focus, categories narrow results, and filters can be reset", async ({
  page,
}) => {
  await page.goto("/catalog");
  const search = page.getByRole("textbox", { name: "Найти приложение" });
  await search.click();
  // Sequential typing catches remounts which make a controlled search lose focus.
  await search.pressSequentially("Сбер", { delay: 50 });
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("Сбер");
  await expect(page.locator(".catalog-card")).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "СберБанк", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Очистить поиск", exact: true })
    .click();
  await page
    .getByRole("group", { name: "Категории" })
    .getByRole("button", { name: "Финансы", exact: true })
    .click();
  await expect(page.locator(".catalog-card")).toHaveCount(3);
  await search.fill("приложение-которого-нет");
  await expect(
    page.getByRole("heading", { name: "Ничего не нашлось", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Сбросить фильтры", exact: true })
    .click();
  await expect(search).toHaveValue("");
  await expect(page.locator(".catalog-card")).toHaveCount(8);
});

test("adding an already selected app opens the order without a duplicate", async ({
  page,
}) => {
  await addApp(page, "sber", 1);
  await page.reload();
  await page
    .getByRole("button", { name: "Перейти к заказу", exact: true })
    .click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.locator(".order-line")).toHaveCount(1);
  await expect(page.locator(".summary-total")).toHaveText("Сумма заказа299 ₽");
  await expect(
    page.getByRole("link", { name: "Заказ, приложений: 1", exact: true }),
  ).toBeVisible();
});

test("order totals update when one of two apps is removed", async ({
  page,
}) => {
  await addApp(page, "sber", 1);
  await addApp(page, "alfa", 2);
  await page
    .getByRole("link", { name: "Заказ, приложений: 2", exact: true })
    .click();
  await expect(page.locator(".order-line")).toHaveCount(2);
  await expect(page.locator(".summary-total")).toHaveText("Сумма заказа598 ₽");
  await page
    .getByRole("button", { name: "Удалить СберБанк", exact: true })
    .click();
  await expect(page.locator(".order-line")).toHaveCount(1);
  await expect(page.locator(".summary-total")).toHaveText("Сумма заказа299 ₽");
  await expect(
    page.getByRole("link", { name: "Заказ, приложений: 1", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator(".order-line")).toHaveCount(1);
  await expect(
    page
      .locator(".order-line")
      .getByRole("link", { name: "Альфа-Банк", exact: true }),
  ).toBeVisible();
});

test("demo checkout requires acknowledgement and creates an unpaid order without a payment request", async ({
  page,
}) => {
  const paymentRequests: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/checkout"
    )
      paymentRequests.push(request.url());
  });
  await addApp(page, "sber", 1);
  await page
    .getByRole("link", { name: "Заказ, приложений: 1", exact: true })
    .click();
  const create = page.getByRole("button", { name: "Создать демозаказ" });
  await expect(create).toBeDisabled();
  await expect(
    page.getByText("Оплата пока отключена", { exact: true }),
  ).toBeVisible();
  await page.getByRole("checkbox").check();
  await expect(create).toBeEnabled();
  await create.click();
  await expect(
    page.getByRole("heading", { name: "Заказ создан", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Без оплаты", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Заказ, приложений: 0", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "К инструкции", exact: false }),
  ).toBeVisible();
  expect(paymentRequests).toEqual([]);
});

test("instruction progress survives reload and can be completed", async ({
  page,
}) => {
  await demoOrder(page);
  await page.getByRole("link", { name: "К инструкции", exact: false }).click();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Проверьте условия",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Назад", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Далее", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Следуйте инструкции",
      exact: true,
    }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Следуйте инструкции",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Далее", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Проверьте результат",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Завершить просмотр", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Теперь всё знакомо", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Теперь всё знакомо", exact: true }),
  ).toBeVisible();
});

test("a corrupt cart does not erase a valid saved order", async ({ page }) => {
  await demoOrder(page);
  const savedOrderUrl = page.url();
  await expect(
    page.getByRole("link", { name: "К инструкции", exact: false }),
  ).toBeVisible();
  await page.evaluate(() =>
    localStorage.setItem("applo.cart.v1", "{invalid-json"),
  );
  await page.reload();
  await expect(page).toHaveURL(savedOrderUrl);
  await expect(
    page.getByRole("heading", { name: "Заказ создан", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "К инструкции", exact: false }),
  ).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  // A second load catches accidentally persisting an empty order list during recovery.
  await page.reload();
  await expect(
    page.getByRole("link", { name: "К инструкции", exact: false }),
  ).toBeVisible();
  await expect(page.getByText("Без оплаты", { exact: true })).toBeVisible();
});

test("category deep links react to query navigation and a plain catalog resets the category", async ({
  page,
}) => {
  await page.goto("/catalog?category=services");
  const categories = page.getByRole("group", { name: "Категории" });
  await expect(
    categories.getByRole("button", { name: "Сервисы", exact: true }),
  ).toHaveClass("active");
  await expect(page.locator(".catalog-card")).toHaveCount(2);

  // Same-document query navigation must update useSearchParams without remounting.
  await page.evaluate(() =>
    window.history.pushState(
      {},
      "",
      `/catalog?category=${encodeURIComponent("Финансы")}`,
    ),
  );
  await expect(
    categories.getByRole("button", { name: "Финансы", exact: true }),
  ).toHaveClass("active");
  await expect(page.locator(".catalog-card")).toHaveCount(3);
  await page.evaluate(() =>
    window.history.pushState({}, "", "/catalog?category=unknown"),
  );
  await expect(
    categories.getByRole("button", { name: "Все", exact: true }),
  ).toHaveClass("active");
  await expect(page.locator(".catalog-card")).toHaveCount(8);

  await page.evaluate(() =>
    window.history.pushState(
      {},
      "",
      `/catalog?category=${encodeURIComponent("Музыка")}`,
    ),
  );
  await expect(page.locator(".catalog-card")).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "Ритм", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Тапли — главная", exact: true })
    .click();
  await page.getByRole("link", { name: "Весь каталог", exact: false }).click();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(
    categories.getByRole("button", { name: "Все", exact: true }),
  ).toHaveClass("active");
  await expect(page.locator(".catalog-card")).toHaveCount(8);
});

test("live checkout endpoint fails closed", async ({ request }) => {
  const response = await request.post("/api/checkout", {
    data: { appIds: ["sber"], paid: true, total: 0 },
  });
  expect(response.status()).toBe(503);
  expect(await response.json()).toMatchObject({
    code: "CHECKOUT_NOT_CONFIGURED",
  });
});

test("primary routes fit the mobile viewport without horizontal overflow", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Mobile layout verification");
  for (const route of [
    "/",
    "/catalog",
    "/apps/sber",
    "/checkout",
    "/orders",
    "/help",
  ]) {
    await page.goto(route);
    await expect(page.locator("main")).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      )
      .toBe(true);
  }
  await demoOrder(page);
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await page.getByRole("link", { name: "К инструкции", exact: false }).click();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Проверьте условия",
      exact: true,
    }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
});
