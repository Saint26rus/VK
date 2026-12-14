import { expect, test } from "@playwright/test";

test("the Tapli Pay announcement leads from home to the preview and back to the catalog", async ({
  page,
}) => {
  await page.goto("/");
  const headerLink = page
    .getByRole("banner")
    .getByRole("link", { name: "Tapli Pay" });
  await expect(headerLink).toBeVisible();
  await expect(headerLink).toHaveAttribute("href", "/pay");
  const announcement = page
    .getByRole("main")
    .getByRole("link", { name: /Tapli\s*Pay/i });
  await expect(announcement).toBeVisible();
  await announcement.click();
  await expect(page).toHaveURL(/\/pay$/);
  await expect(headerLink).toHaveAttribute("aria-current", "page");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveAccessibleName(
    /Tapli\s*Pay/i,
  );
  await expect(main.getByText(/В разработке/i).first()).toBeVisible();
  await expect(main).toContainText("Apple Pay");
  await main.locator('a[href="/catalog"]:visible').first().click();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(
    page.getByRole("textbox", { name: "Найти приложение", exact: true }),
  ).toBeVisible();
});

test("the Tapli Pay deep link provides readable answers without collecting card data or initiating a transaction", async ({
  page,
}, testInfo) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (
      pathname.startsWith("/api/") &&
      !["GET", "HEAD"].includes(request.method())
    )
      writes.push(pathname);
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const response = await page.goto("/pay");
  expect(response?.status()).toBe(200);
  const main = page.getByRole("main");
  const question = main.locator("details").first();
  const summary = question.locator("summary");
  await expect(summary).toBeVisible();
  await expect(summary).not.toBeEmpty();
  if (!(await question.evaluate((el) => el.hasAttribute("open"))))
    await summary.click();
  await expect(question).toHaveJSProperty("open", true);
  await expect(question.locator("summary ~ *").first()).toBeVisible();
  await expect(
    main.locator(
      'form, input, textarea, iframe, a[href^="/checkout"], a[href^="/install/"], a[href^="itms-services:"]',
    ),
  ).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  const widths =
    testInfo.project.name === "mobile" ? [320, 390, 430] : [768, 1024, 1440];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(
        () =>
          page.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          ),
        { message: `Tapli Pay page overflow at ${width}px` },
      )
      .toBeLessThanOrEqual(0);
  }
  await summary.click();
  await expect(question).toHaveJSProperty("open", false);
  expect(writes).toEqual([]);
});
