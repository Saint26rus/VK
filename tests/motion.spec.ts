import { expect, test, type Locator, type Page } from "@playwright/test";

async function heroPointer(hero: Locator) {
  return hero.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      x: Number.parseFloat(style.getPropertyValue("--pointer-x")) || 0,
      y: Number.parseFloat(style.getPropertyValue("--pointer-y")) || 0,
    };
  });
}

async function expectNoOverflow(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
}

test("desktop hero responds to the pointer while its heading stays fixed", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "Fine-pointer desktop interaction",
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.getByRole("main")).toHaveClass(/motion-ready/);
  const hero = page.locator(".hero");
  const heading = hero.getByRole("heading", { level: 1 });
  await expect(hero).toHaveCSS("opacity", "1");
  await expect
    .poll(() =>
      hero.evaluate((element) => {
        const translate = getComputedStyle(element).translate;
        return (
          translate === "none" ||
          translate.split(/\s+/).every((part) => Number.parseFloat(part) === 0)
        );
      }),
    )
    .toBe(true);
  const bounds = await hero.boundingBox();
  expect(bounds).not.toBeNull();
  if (!bounds) return;

  // Start at the neutral center, then move toward a corner of the hero.
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  const initialHeading = await heading.boundingBox();
  await page.mouse.move(
    bounds.x + bounds.width * 0.78,
    bounds.y + bounds.height * 0.72,
  );
  await expect
    .poll(async () => Math.abs((await heroPointer(hero)).x))
    .toBeGreaterThan(0.1);
  await expect
    .poll(async () => Math.abs((await heroPointer(hero)).y))
    .toBeGreaterThan(0.1);
  const pointer = await heroPointer(hero);
  expect(Math.abs(pointer.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(pointer.y)).toBeLessThanOrEqual(1);
  const movedHeading = await heading.boundingBox();
  expect(initialHeading).not.toBeNull();
  expect(movedHeading).not.toBeNull();
  if (initialHeading && movedHeading) {
    expect(Math.abs(movedHeading.x - initialHeading.x)).toBeLessThan(0.5);
    expect(Math.abs(movedHeading.y - initialHeading.y)).toBeLessThan(0.5);
  }
  await expectNoOverflow(page);

  await page.mouse.move(1, 1);
  await expect.poll(() => heroPointer(hero)).toEqual({ x: 0, y: 0 });
});

test("scrolling updates the header and reveals an approaching section", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.getByRole("main")).toHaveClass(/motion-ready/);
  const header = page.locator(".site-header");
  await expect(header).not.toHaveClass(/is-scrolled/);
  const lowerSection = page.locator("[data-reveal]").last();
  await expect(lowerSection).toBeAttached();
  await lowerSection.scrollIntoViewIfNeeded();
  await expect(header).toHaveClass(/is-scrolled/);
  await expect(lowerSection).toHaveClass(/is-revealed/);
  await expect(lowerSection).toBeVisible();
  await expectNoOverflow(page);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(header).not.toHaveClass(/is-scrolled/);
});

test("reduced motion keeps content visible and the purchase path usable", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main).not.toHaveClass(/motion-ready/);
  const sections = page.locator("[data-reveal]");
  expect(await sections.count()).toBeGreaterThan(0);
  for (const section of await sections.all()) {
    await section.scrollIntoViewIfNeeded();
    await expect(section).toBeVisible();
    await expect(section).toHaveCSS("opacity", "1");
  }
  const decorativeTranslations = await page
    .locator(".hero-art, .floating-app, .orbit")
    .evaluateAll((elements) =>
      elements.map((element) => getComputedStyle(element).translate),
    );
  expect(decorativeTranslations.length).toBeGreaterThan(0);
  for (const translate of decorativeTranslations) {
    expect(
      translate === "none" ||
        translate.split(/\s+/).every((part) => Number.parseFloat(part) === 0),
    ).toBe(true);
  }
  await page
    .getByRole("link", { name: "Тапли — главная", exact: true })
    .click();
  await page
    .getByRole("link", { name: "Найти приложение", exact: true })
    .click();
  await expect(page).toHaveURL(/\/catalog$/);
  await page.getByRole("heading", { name: "Snapchat", exact: true }).click();
  await page
    .getByRole("button", { name: "Добавить в заказ", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Перейти к заказу", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Ваш заказ", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Создать демозаказ" }),
  ).toBeDisabled();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Создать демозаказ" }).click();
  await expect(
    page.getByRole("heading", { name: "Заказ создан", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("main")).not.toHaveClass(/motion-ready/);
});

test("touch interaction does not enable pointer parallax", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "mobile",
    "Touch-only mobile interaction",
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.getByRole("main")).toBeVisible();
  const hero = page.locator(".hero");
  const bounds = await hero.boundingBox();
  expect(bounds).not.toBeNull();
  if (!bounds) return;
  // A touch-generated pointer event must leave the decorative offset neutral.
  await hero.dispatchEvent("pointermove", {
    pointerType: "touch",
    clientX: bounds.x + bounds.width * 0.9,
    clientY: bounds.y + bounds.height * 0.8,
  });
  await page.touchscreen.tap(
    bounds.x + bounds.width * 0.85,
    Math.min(bounds.y + bounds.height * 0.6, 780),
  );
  await expect.poll(() => heroPointer(hero)).toEqual({ x: 0, y: 0 });
  await expectNoOverflow(page);
});

test("store pages do not show GPT, ChatGPT or OpenAI branding", async ({
  page,
}) => {
  for (const route of [
    "/",
    "/catalog",
    "/apps/snapchat",
    "/checkout",
    "/orders",
    "/help",
  ]) {
    await page.goto(route);
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(
      /GPT|ChatGPT|OpenAI|ГПТ/i,
      { useInnerText: true },
    );
  }
});
