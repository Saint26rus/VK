import { expect, test, type Page } from "@playwright/test";

async function chapterProgress(page: Page) {
  return page.locator('[data-cinema-chapter="intro"]').evaluate((element) => {
    const value = Number.parseFloat(
      getComputedStyle(element).getPropertyValue("--chapter-progress"),
    );
    return Number.isFinite(value) ? value : 0;
  });
}

test("cinematic chapters respond to native scrolling and can be paused", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator("body")).toHaveClass(/cinema-theme/);
  await expect(page.getByRole("main")).toHaveClass(/motion-ready/);
  await expect(page.locator("[data-cinema-chapter]")).toHaveCount(3);

  const first = page.locator('[data-cinema-chapter="intro"]');
  const bounds = await first.boundingBox();
  expect(bounds).not.toBeNull();
  const starting = await chapterProgress(page);
  await page.evaluate(
    (top) => window.scrollTo({ top, behavior: "instant" }),
    Math.round(bounds!.y + bounds!.height * 0.6),
  );
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(100);
  await expect
    .poll(() => chapterProgress(page))
    .toBeGreaterThan(starting + 0.05);
  expect(await chapterProgress(page)).toBeLessThanOrEqual(1);

  const pause = page.getByRole("button", {
    name: "Остановить анимацию",
    exact: true,
  });
  await pause.click();
  const resume = page.getByRole("button", {
    name: "Включить анимацию",
    exact: true,
  });
  await expect(resume).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("body")).toHaveAttribute(
    "data-motion-paused",
    "true",
  );
  await expect(page.getByRole("main")).not.toHaveClass(/motion-ready/);
  const stopped = await chapterProgress(page);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect.poll(() => chapterProgress(page)).toBe(stopped);
  await expect(
    page.getByRole("link", { name: "Найти приложение", exact: true }),
  ).toBeVisible();

  // The user's pause applies to a different functional page as well.
  await page
    .getByRole("link", { name: "Найти приложение", exact: true })
    .click();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(page.locator("body")).toHaveAttribute(
    "data-motion-paused",
    "true",
  );
  await expect(page.getByRole("main")).not.toHaveClass(/motion-ready/);
  await page
    .getByRole("button", { name: "Включить анимацию", exact: true })
    .click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-motion-paused",
    "false",
  );
  await expect(page.getByRole("main")).toHaveClass(/motion-ready/);
});

test("a local poster preserves the scene and navigation when WebGL is unavailable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value(this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        if (["webgl", "webgl2", "experimental-webgl"].includes(type))
          return null;
        return Reflect.apply(original, this, [type, ...args]);
      },
    });
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const scene = page.locator(".hero .cinematic-scene").first();
  await expect(scene).toHaveAttribute("data-scene-state", "fallback", {
    timeout: 15000,
  });
  const poster = scene.locator(".cinematic-scene-poster");
  await expect(poster).toBeVisible();
  const image = poster.locator("img").first();
  await expect(image).toBeVisible();
  await expect
    .poll(() =>
      image.evaluate((element) => (element as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(image).toHaveAttribute("src", /^\/artwork\//);
  await page
    .getByRole("link", { name: "Найти приложение", exact: true })
    .click();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(
    page.getByRole("textbox", { name: "Найти приложение", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("3D decoration fits its frame and does not intercept the interface", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const scene = page.locator(".hero .cinematic-scene").first();
  await expect(scene).toHaveAttribute(
    "data-scene-state",
    /^(ready|fallback)$/,
    { timeout: 15000 },
  );
  await expect(scene).toHaveAttribute("aria-hidden", "true");
  await expect(scene).toHaveCSS("pointer-events", "none");
  if ((await scene.getAttribute("data-scene-state")) === "ready") {
    const canvas = scene.locator("canvas");
    await expect(canvas).toBeVisible();
    const dimensions = await canvas.evaluate((element) => ({
      width: (element as HTMLCanvasElement).width,
      height: (element as HTMLCanvasElement).height,
    }));
    expect(dimensions.width).toBeGreaterThan(10);
    expect(dimensions.height).toBeGreaterThan(10);
    const frame = await scene.boundingBox();
    const painted = await canvas.boundingBox();
    expect(frame).not.toBeNull();
    expect(painted).not.toBeNull();
    expect(painted!.width).toBeLessThanOrEqual(frame!.width + 1);
    expect(painted!.height).toBeLessThanOrEqual(frame!.height + 1);
  }
  await expect(
    page.getByRole("link", { name: "Найти приложение", exact: true }),
  ).toBeEnabled();
});

test("the cinematic theme reaches every service page without mobile overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const route of [
    "/",
    "/catalog",
    "/apps/max",
    "/installer",
    "/account",
    "/help",
    "/legal/privacy",
    "/checkout",
    "/install/max",
  ]) {
    await page.goto(route);
    await expect(page.locator("body")).toHaveClass(/cinema-theme/);
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      )
      .toBe(true);
    const colors = await page.locator("body").evaluate((body) => {
      const style = getComputedStyle(body);
      return {
        background:
          style.backgroundColor
            .match(/[\d.]+/g)
            ?.slice(0, 3)
            .map(Number) ?? [],
        foreground:
          style.color
            .match(/[\d.]+/g)
            ?.slice(0, 3)
            .map(Number) ?? [],
      };
    });
    expect(colors.background.length, route).toBe(3);
    expect(Math.max(...colors.background), route).toBeLessThan(48);
    expect(Math.max(...colors.foreground), route).toBeGreaterThan(170);
  }
});
