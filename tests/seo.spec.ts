import { expect, test } from "@playwright/test";

if (process.env.TAPLI_SEO_TEST_URL)
  test.use({ baseURL: process.env.TAPLI_SEO_TEST_URL });

test("robots and sitemap are real crawl documents without private routes", async ({
  request,
}) => {
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(robots.headers()["content-type"]).toContain("text/plain");
  const rules = await robots.text();
  expect(rules).toMatch(/^Disallow: \/$/m);
  for (const path of ["/account", "/api/", "/install/", "/checkout"])
    expect(rules).toContain(`Disallow: ${path}`);
  expect(rules).toMatch(/^Sitemap: https:\/\/[^\s]+\/sitemap.xml$/m);

  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  expect(sitemap.headers()["content-type"]).toContain("application/xml");
  const xml = await sitemap.text();
  expect(xml).toContain(
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
  );
  const urls = Array.from(
    xml.matchAll(/<loc>(.*?)<\/loc>/g),
    (match) => new URL(match[1]),
  );
  expect(urls.length).toBeGreaterThan(44);
  expect(new Set(urls.map((url) => url.href)).size).toBe(urls.length);
  expect(urls.every((url) => url.protocol === "https:")).toBe(true);
  expect(urls.some((url) => url.pathname === "/catalog")).toBe(true);
  expect(urls.some((url) => url.pathname === "/apps/max")).toBe(true);
  expect(urls.some((url) => url.pathname === "/legal/privacy")).toBe(true);
  expect(
    urls.some((url) =>
      /^\/(?:account|api|install|installer|checkout|orders|guide|trial|review|tools)(?:\/|$)/.test(
        url.pathname,
      ),
    ),
  ).toBe(false);
  expect(urls.every((url) => !url.search && !url.hash)).toBe(true);
});

test("public pages have canonical metadata while the demo remains noindex", async ({
  page,
}) => {
  for (const path of [
    "/",
    "/catalog",
    "/apps/max",
    "/help",
    "/legal/privacy",
  ]) {
    await page.goto(`${path}?source=shared`);
    const canonical = page.locator('head link[rel="canonical"]');
    await expect(canonical).toHaveCount(1);
    const url = new URL((await canonical.getAttribute("href"))!);
    expect(url.protocol).toBe("https:");
    expect(url.pathname).toBe(path);
    expect(url.search).toBe("");
    await expect(page.locator('head meta[name="robots"]')).toHaveAttribute(
      "content",
      "noindex, nofollow",
    );
    const graphUrl = await page
      .locator('head meta[property="og:url"]')
      .getAttribute("content");
    expect(new URL(graphUrl!).href).toBe(url.href);
    await expect(page.locator('head meta[name="description"]')).toHaveAttribute(
      "content",
      /.+/,
    );
  }
});

test("unknown storefront paths return 404 rather than a successful homepage", async ({
  request,
}) => {
  for (const path of [
    "/this-page-does-not-exist",
    "/apps/this-app-does-not-exist",
    "/catalog/deeper",
  ]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});
