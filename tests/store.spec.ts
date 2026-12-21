import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import approvedArtwork from "../src/lib/approved-app-artwork.json";
import artworkSources from "../docs/original-app-icons.sources.json";
import {
  apps,
  categories as catalogCategories,
  findApp,
  money,
} from "../src/lib/catalog";

const primary = findApp("snapchat")!;
const secondary = findApp("rutube")!;
const countInCategory = (category: string) =>
  apps.filter((app) => app.category === category).length;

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

test("all visible apps use one of the two installation prices", () => {
  expect(apps).toHaveLength(44);
  expect(apps.filter((app) => app.price === 299)).toHaveLength(17);
  expect(apps.filter((app) => app.price === 199)).toHaveLength(27);
  expect(findApp("vk-vkusnyashka")?.price).toBe(299);
});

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
  await expect(page.locator(".catalog-card")).toHaveCount(
    countInCategory("ИИ"),
  );
  await search.fill("приложение-которого-нет");
  await expect(
    page.getByRole("heading", { name: "Ничего не нашлось", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Сбросить фильтры", exact: true })
    .click();
  await expect(search).toHaveValue("");
  await expect(page.locator(".catalog-card")).toHaveCount(apps.length);
});

test("all imported apps appear in their category without private source links", async ({
  page,
}) => {
  await page.goto("/catalog");
  const cards = page.locator(".catalog-card");
  await expect(cards).toHaveCount(apps.length);
  await expect
    .poll(async () => (await cards.locator("h2").allTextContents()).sort())
    .toEqual(apps.map((app) => app.name).sort());
  await expect(
    cards.getByText("Готовим установку", { exact: true }),
  ).toHaveCount(apps.length);
  for (const app of apps) {
    await expect(
      cards.getByRole("link", {
        name: `Установить ${app.name}: проверить доступ`,
        exact: true,
      }),
    ).toHaveAttribute("href", `/install/${app.id}`);
  }
  const categoryControls = page.getByRole("group", { name: "Категории" });
  await expect(categoryControls.getByRole("button")).toHaveText(
    catalogCategories,
  );
  for (const category of catalogCategories.slice(1)) {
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

test("all 44 apps use verified local original icons on catalog, details and installation", async ({
  page,
  request,
}) => {
  const approved = approvedArtwork as Record<string, string>;
  const sources = new Map(
    artworkSources.map((source) => [source.appId, source]),
  );
  expect(apps).toHaveLength(44);
  expect(Object.keys(approved).sort()).toEqual(
    apps.map((app) => app.id).sort(),
  );
  expect([...sources.keys()].sort()).toEqual(apps.map((app) => app.id).sort());
  for (const app of apps) {
    const source = sources.get(app.id)!;
    expect(source.path).toBe(approved[app.id]);
    const artwork = await request.get(source.path);
    expect(artwork.status(), app.id).toBe(200);
    const body = await artwork.body();
    expect(createHash("sha256").update(body).digest("hex"), app.id).toBe(
      source.sha256,
    );
    if (source.format === "png") {
      expect(artwork.headers()["content-type"]).toContain("image/png");
      expect(Array.from(body.subarray(0, 8))).toEqual([
        137, 80, 78, 71, 13, 10, 26, 10,
      ]);
      // Standard PNG is browser-readable; Apple's IPA-only CgBI is decoded at import.
      expect(body.subarray(12, 16).toString()).toBe("IHDR");
    } else {
      expect(source.format).toBe("jpg");
      expect(artwork.headers()["content-type"]).toContain("image/jpeg");
      expect(Array.from(body.subarray(0, 3))).toEqual([255, 216, 255]);
    }
  }

  const requestedOrigins = new Set<string>();
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol)) requestedOrigins.add(url.origin);
  });
  await page.goto("/catalog", { waitUntil: "networkidle" });
  const origin = new URL(page.url()).origin;
  for (const app of apps) {
    const card = page.locator(
      `.catalog-card:has(.catalog-card-link[href="/apps/${app.id}"])`,
    );
    const icon = card.locator(".app-icon-artwork");
    await expect(icon).toHaveCount(1);
    await expect(icon).toHaveCSS(
      "background-image",
      `url("${origin}${approved[app.id]}")`,
    );
    await expect(icon).toHaveCSS("background-size", "cover");
    await expect(
      card.getByRole("button", {
        name: `Добавить ${app.name} за ${money(app.price)}`,
        exact: true,
      }),
    ).toHaveText(money(app.price));
  }
  expect([...requestedOrigins]).toEqual([origin]);

  const app = findApp("yandex-pay")!;
  await page.goto(`/apps/${app.id}`);
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { level: 1, name: app.name, exact: true }),
  ).toBeVisible();
  const detailIcons = main.locator(".app-icon-artwork.app-icon-large");
  await expect(detailIcons).toHaveCount(2);
  for (const icon of await detailIcons.all()) {
    await expect(icon).toHaveCSS(
      "background-image",
      `url("${origin}${approved[app.id]}")`,
    );
  }
  await expect(main.locator(".purchase-price")).toContainText(money(app.price));
  await expect(
    main.getByRole("link", { name: "Установить", exact: true }),
  ).toHaveAttribute("href", `/install/${app.id}`);
  await page.goto(`/install/${app.id}`);
  await expect(page.locator(".install-app-icon.app-icon-artwork")).toHaveCSS(
    "background-image",
    `url("${origin}${approved[app.id]}")`,
  );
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
    main.getByText("Установка в Safari", { exact: true }).first(),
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
  await expect(page.locator(".demo-strip")).toContainText("Оплата отключена");
  await expect(page.locator(".checkout-grid .notice")).toContainText(
    "Порядок возврата опубликуем до начала продаж",
  );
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

test("category deep links react to query navigation and a plain catalog resets the category", async ({
  page,
}) => {
  await page.goto("/catalog?category=services");
  const categories = page.getByRole("group", { name: "Категории" });
  await expect(
    categories.getByRole("button", { name: "Сервисы", exact: true }),
  ).toHaveClass("active");
  await expect(page.locator(".catalog-card")).toHaveCount(
    countInCategory("Сервисы"),
  );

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
  await expect(page.locator(".catalog-card")).toHaveCount(
    countInCategory("ИИ"),
  );
  await page.evaluate(() =>
    window.history.pushState({}, "", "/catalog?category=unknown"),
  );
  await expect(
    categories.getByRole("button", { name: "Все", exact: true }),
  ).toHaveClass("active");
  await expect(page.locator(".catalog-card")).toHaveCount(apps.length);

  await page.evaluate(() =>
    window.history.pushState(
      {},
      "",
      `/catalog?category=${encodeURIComponent("Игры")}`,
    ),
  );
  await expect(page.locator(".catalog-card")).toHaveCount(
    countInCategory("Игры"),
  );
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
  await expect(page.locator(".catalog-card")).toHaveCount(apps.length);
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
});

test("checkout cannot create demonstration or paid orders", async ({
  page,
}) => {
  await addApp(page, "snapchat", 1);
  await page
    .getByRole("link", { name: "Заказ, приложений: 1", exact: true })
    .click();
  await expect(
    page.getByText("Оплата пока отключена", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Скоро откроем покупки" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Создать демозаказ" }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() => localStorage.getItem("applo.demo-orders.v1")),
  ).toBeNull();
});

test("selected app has a prominent guarded installation action", async ({
  page,
}) => {
  for (const id of ["snapchat", "rutube", "vk-original", "premier-zoo"]) {
    await page.goto(`/apps/${id}`);
    const action = page.locator(".detail-install-action");
    const install = action.getByRole("link", {
      name: "Установить",
      exact: true,
    });
    await expect(install).toBeVisible();
    await expect(install).toHaveAttribute("href", `/install/${id}`);
    await expect(install).toHaveClass(/button-primary/);
    await install.click();
    await expect(page).toHaveURL(new RegExp(`/install/${id}$`));
  }
});
