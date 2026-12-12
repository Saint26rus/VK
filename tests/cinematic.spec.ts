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
  await expect(scene).toHaveAttribute("data-scene-state", "photographic", {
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
  const orbit = page.locator(
    '[data-cinema-chapter="discover"] .cinematic-scene',
  );
  await orbit.scrollIntoViewIfNeeded();
  await expect(orbit).toHaveAttribute("data-scene-state", "photographic");
  await expect(orbit.locator("canvas")).toHaveCount(0);
  await page
    .getByRole("link", { name: "Найти приложение", exact: true })
    .click();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(
    page.getByRole("textbox", { name: "Найти приложение", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("all three local studio renders fit their frame and do not intercept the interface", async ({
  page,
  request,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  for (const [chapter, file] of [
    ["intro", "phone"],
    ["discover", "orbit"],
    ["install", "installer"],
  ]) {
    const scene = page.locator(
      `[data-cinema-chapter="${chapter}"] .cinematic-scene`,
    );
    await scene.scrollIntoViewIfNeeded();
    await expect(scene).toHaveAttribute("data-scene-state", "photographic");
    await expect(scene).toHaveAttribute("aria-hidden", "true");
    await expect(scene).toHaveCSS("pointer-events", "none");
    await expect(scene.locator("canvas")).toHaveCount(0);
    const photo = scene.locator(".cinematic-poster-photo");
    const path = `/artwork/cinema/${file}-realistic.webp`;
    await expect(photo).toHaveAttribute("src", path);
    await expect
      .poll(() =>
        photo.evaluate((img) => (img as HTMLImageElement).naturalWidth),
      )
      .toBe(836);
    const response = await request.get(path);
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toContain("image/webp");
    const frame = await scene.boundingBox();
    const painted = await photo.boundingBox();
    expect(frame).not.toBeNull();
    expect(painted).not.toBeNull();
    expect(painted!.width).toBeLessThanOrEqual(frame!.width + 1);
    expect(painted!.height).toBeLessThanOrEqual(frame!.height + 1);
  }
  await expect(
    page.getByRole("link", { name: "Найти приложение", exact: true }),
  ).toBeEnabled();
});

test("actual WebGL renders a nonempty app orbit", async ({
  page,
}, testInfo) => {
  test.skip(
    process.env.TAPLI_TEST_WEBGL !== "true" ||
      testInfo.project.name !== "desktop",
    "Run the isolated desktop renderer with TAPLI_TEST_WEBGL=true",
  );
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // A single real frame exercises the renderer without continuously saturating
  // the software GPU used by headless CI. DOM motion is tested separately.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/catalog", { waitUntil: "networkidle" });
  // The animated orbit remains the catalog backdrop. Isolate its canvas for
  // the renderer pixel test, independently of the decorative page tint.
  await page.addStyleTag({
    content:
      ".cinema-route-backdrop{opacity:1;z-index:10}.cinema-route-backdrop>.cinematic-scene{opacity:1;right:0;width:100vw}.cinema-backdrop-vignette{display:none}",
  });
  const scene = page.locator(".cinema-route-backdrop .cinematic-scene");
  try {
    await expect(scene).toHaveAttribute("data-scene-state", "ready", {
      timeout: 45000,
    });
    await expect(scene).toHaveAttribute("aria-hidden", "true");
    await expect(scene).toHaveCSS("pointer-events", "none");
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

    // Read the displayed pixels from a screenshot: the WebGL drawing buffer can
    // legitimately be cleared after presentation when preserveDrawingBuffer=false.
    const png = await canvas.screenshot({ timeout: 45000 });
    const pixels = await page.evaluate(async (base64) => {
      const picture = new Image();
      picture.src = "data:image/png;base64," + base64;
      await picture.decode();
      const sample = document.createElement("canvas");
      sample.width = picture.width;
      sample.height = picture.height;
      const context = sample.getContext("2d")!;
      context.drawImage(picture, 0, 0);
      const rgba = context.getImageData(0, 0, sample.width, sample.height).data;
      let bright = 0;
      let colored = 0;
      for (let index = 0; index < rgba.length; index += 16) {
        const red = rgba[index];
        const green = rgba[index + 1];
        const blue = rgba[index + 2];
        if (Math.max(red, green, blue) > 160) bright++;
        if (Math.max(red, green, blue) - Math.min(red, green, blue) > 35)
          colored++;
      }
      return { bright, colored };
    }, png.toString("base64"));
    expect(pixels.bright).toBeGreaterThan(100);
    expect(pixels.colored).toBeGreaterThan(500);
    await expect(
      page.getByRole("textbox", { name: "Найти приложение", exact: true }),
    ).toBeEnabled();
    expect(errors).toEqual([]);
  } finally {
    // Stop all page animation before tearing down the software GPU context.
    const pause = page.getByRole("button", {
      name: "Остановить анимацию",
      exact: true,
    });
    if (await pause.isVisible()) await pause.click({ timeout: 15000 });
  }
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
