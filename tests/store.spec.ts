import { expect, test, type Page } from "@playwright/test";
import { apps, findApp, money } from "../src/lib/catalog";

const primary = findApp("snapchat")!;
const secondary = findApp("rutube")!;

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
  await addApp(page, "snapchat", 1);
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
  await search.pressSequentially("Snap", { delay: 50 });
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("Snap");
  await expect(page.locator(".catalog-card")).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "Snapchat", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Очистить поиск", exact: true })
    .click();
  await page
    .getByRole("group", { name: "Категории" })
    .getByRole("button", { name: "ИИ", exact: true })
    .click();
  await expect(page.locator(".catalog-card")).toHaveCount(4);
  await search.fill("приложение-которого-нет");
  await expect(
    page.getByRole("heading", { name: "Ничего не нашлось", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Сбросить фильтры", exact: true })
    .click();
  await expect(search).toHaveValue("");
  await expect(page.locator(".catalog-card")).toHaveCount(28);
});

test("all 28 imported apps appear in their category without private source links", async ({
  page,
}) => {
  await page.goto("/catalog");
  const cards = page.locator(".catalog-card");
  await expect(cards).toHaveCount(28);
  await expect
    .poll(async () => (await cards.locator("h2").allTextContents()).sort())
    .toEqual(apps.map((app) => app.name).sort());
  await expect(
    cards.getByText("Готовим установку", { exact: true }),
  ).toHaveCount(28);
  const categoryControls = page.getByRole("group", { name: "Категории" });
  await expect(categoryControls.getByRole("button")).toHaveText([
    "Все",
    "Общение",
    "Видео",
    "Игры",
    "ИИ",
    "Покупки",
    "Сервисы",
  ]);
  for (const category of [
    "Общение",
    "Видео",
    "Игры",
    "ИИ",
    "Покупки",
    "Сервисы",
  ]) {
    await categoryControls
      .getByRole("button", { name: category, exact: true })
      .click();
    const expected = apps.filter((app) => app.category === category);
    await expect(cards).toHaveCount(expected.length);
    await expect(cards.locator("h2")).toHaveText(
      expected.map((app) => app.name),
    );
  }
  await expect(page.getByRole("main")).not.toContainText(
    /@mail\.ru|drive\.google\.com/i,
  );
  await expect(
    page.locator(
      'a[href*="drive.google.com"], a[href^="itms-services:"], a[href$=".ipa"]',
    ),
  ).toHaveCount(0);
});

test("an imported app displays its version, compatibility, preparation state and service price", async ({
  page,
}) => {
  await page.goto(`/apps/${primary.id}`);
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { level: 1, name: primary.name, exact: true }),
  ).toBeVisible();
  await expect(main).toContainText("Версия");
  await expect(main).toContainText(primary.version!);
  await expect(main).toContainText("Минимальная iOS");
  await expect(main).toContainText(primary.minimumIos!);
  await expect(main).toContainText("Размер файла");
  await expect(
    main.getByText("Готовим установку", { exact: true }).first(),
  ).toBeVisible();
  await expect(main.locator(".purchase-price")).toContainText(
    money(primary.price),
  );
  await expect(main).not.toContainText(/@mail\.ru|drive\.google\.com/i);
  await expect(
    main.locator(
      'a[href*="drive.google.com"], a[href^="itms-services:"], a[href$=".ipa"]',
    ),
  ).toHaveCount(0);
});

test("a saved legacy demo order remains readable after catalog replacement", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "applo.demo-orders.v1",
      JSON.stringify([
        {
          id: "DEMO-LEGACY",
          createdAt: "2026-12-06T12:00:00Z",
          appIds: ["sber"],
          progress: { sber: 1 },
        },
      ]),
    );
  });
  await page.goto("/orders");
  const order = page.locator(".saved-order");
  await expect(order).toHaveCount(1);
  await expect(order).toContainText("СберБанк");
  await order.getByRole("link", { name: "К инструкции", exact: true }).click();
  await expect(page).toHaveURL(/\/guide\/DEMO-LEGACY\/sber$/);
  await expect(
    page.getByRole("heading", { name: "Следуйте инструкции", exact: true }),
  ).toBeVisible();
});

test("adding an already selected app opens the order without a duplicate", async ({
  page,
}) => {
  await addApp(page, "snapchat", 1);
  await page.reload();
  await page
    .getByRole("button", { name: "Перейти к заказу", exact: true })
    .click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.locator(".order-line")).toHaveCount(1);
  await expect(page.locator(".summary-total")).toHaveText(
    `Сумма заказа${money(primary.price)}`,
  );
  await expect(
    page.getByRole("link", { name: "Заказ, приложений: 1", exact: true }),
  ).toBeVisible();
});

test("order totals update when one of two apps is removed", async ({
  page,
}) => {
  await addApp(page, "snapchat", 1);
  await addApp(page, "rutube", 2);
  await page
    .getByRole("link", { name: "Заказ, приложений: 2", exact: true })
    .click();
  await expect(page.locator(".order-line")).toHaveCount(2);
  await expect(page.locator(".summary-total")).toHaveText(
    `Сумма заказа${money(primary.price + secondary.price)}`,
  );
  await page
    .getByRole("button", { name: "Удалить Snapchat", exact: true })
    .click();
  await expect(page.locator(".order-line")).toHaveCount(1);
  await expect(page.locator(".summary-total")).toHaveText(
    `Сумма заказа${money(secondary.price)}`,
  );
  await expect(
    page.getByRole("link", { name: "Заказ, приложений: 1", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator(".order-line")).toHaveCount(1);
  await expect(
    page
      .locator(".order-line")
      .getByRole("link", { name: "RUTUBE", exact: true }),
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
  await addApp(page, "snapchat", 1);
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
  await expect(page.locator(".catalog-card")).toHaveCount(6);

  // Same-document query navigation must update useSearchParams without remounting.
  await page.evaluate(() =>
    window.history.pushState(
      {},
      "",
      `/catalog?category=${encodeURIComponent("ИИ")}`,
    ),
  );
  await expect(
    categories.getByRole("button", { name: "ИИ", exact: true }),
  ).toHaveClass("active");
  await expect(page.locator(".catalog-card")).toHaveCount(4);
  await page.evaluate(() =>
    window.history.pushState({}, "", "/catalog?category=unknown"),
  );
  await expect(
    categories.getByRole("button", { name: "Все", exact: true }),
  ).toHaveClass("active");
  await expect(page.locator(".catalog-card")).toHaveCount(28);

  await page.evaluate(() =>
    window.history.pushState(
      {},
      "",
      `/catalog?category=${encodeURIComponent("Игры")}`,
    ),
  );
  await expect(page.locator(".catalog-card")).toHaveCount(4);
  await expect(
    page.getByRole("heading", { name: "Roblox", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Тапли — главная", exact: true })
    .click();
  await page.getByRole("link", { name: "Весь каталог", exact: false }).click();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(
    categories.getByRole("button", { name: "Все", exact: true }),
  ).toHaveClass("active");
  await expect(page.locator(".catalog-card")).toHaveCount(28);
});

test("live checkout endpoint fails closed", async ({ request }) => {
  const response = await request.post("/api/checkout", {
    data: { appIds: ["snapchat"], paid: true, total: 0 },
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
    "/apps/snapchat",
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
