import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  cinematicAppIcons,
  cinematicDockIcons,
} from "../src/lib/cinematic-assets";

const homeScenes = [
  ["intro", "phone"],
  ["discover", "orbit"],
  ["install", "installer"],
] as const;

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

async function disableWebGL(page: Page) {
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
}

test("a local poster preserves the scene and navigation if the renderer fails", async ({
  page,
  isMobile,
}) => {
  await disableWebGL(page);
  if (isMobile)
    await page.route("**/face-layer.webp", (route) => route.abort());
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const scene = page.locator(".hero .cinematic-scene").first();
  await expect(scene).toHaveAttribute(
    "data-presentation",
    isMobile ? "layers" : "webgl",
  );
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
  const orbit = page.locator(
    '[data-cinema-chapter="discover"] .cinematic-scene',
  );
  await orbit.scrollIntoViewIfNeeded();
  await expect(orbit).toHaveAttribute("data-scene-state", "fallback");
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

test("all three fallback renders fit their frame and respect reduced motion", async ({
  page,
  request,
  isMobile,
}) => {
  await disableWebGL(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  for (const [chapter, file] of homeScenes) {
    const scene = page.locator(
      `[data-cinema-chapter="${chapter}"] .cinematic-scene`,
    );
    await scene.scrollIntoViewIfNeeded();
    await expect(scene).toHaveAttribute(
      "data-presentation",
      isMobile ? "still" : "webgl",
    );
    await expect(scene).toHaveAttribute("data-scene-state", "fallback", {
      timeout: 15000,
    });
    await expect(scene.locator(".cinematic-poster-photo-wrap")).toHaveCSS(
      "animation-name",
      "none",
    );
    await expect(scene.locator(".cinematic-scene-poster")).toHaveCSS(
      "opacity",
      "1",
    );
    await expect(scene).toHaveAttribute("aria-hidden", "true");
    await expect(scene).toHaveCSS("pointer-events", "none");
    await expect(scene.locator("canvas")).toHaveCount(0);
    const photo = scene.locator(".cinematic-poster-photo");
    const path = `/artwork/cinema/${file}-titanium.webp`;
    await expect(photo).toHaveAttribute("src", path);
    await expect
      .poll(() =>
        photo.evaluate((img) => (img as HTMLImageElement).naturalWidth),
      )
      .toBe(1024);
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

// Read just the WebGL canvas. A bright poster behind a blank canvas must
// never count as a successful render, nor can CSS motion change this hash.
async function sampleFrame(canvas: Locator) {
  return canvas.evaluate((element) => {
    const sample = document.createElement("canvas");
    sample.width = sample.height = 192;
    const context = sample.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(element as HTMLCanvasElement, 0, 0, 192, 192);
    const rgba = context.getImageData(0, 0, 192, 192).data;
    let bright = 0;
    let colored = 0;
    let hash = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] < 128) continue;
      const r = rgba[i],
        g = rgba[i + 1],
        b = rgba[i + 2];
      if (Math.max(r, g, b) > 160) bright++;
      if (Math.max(r, g, b) - Math.min(r, g, b) > 35) colored++;
      hash = Math.imul(hash ^ i ^ (r << 16) ^ (g << 8) ^ b, 16777619);
    }
    return { bright, colored, hash };
  });
}

async function checkScene(scene: Locator) {
  await expect(scene).toHaveAttribute("data-presentation", "webgl");
  await expect(scene).toHaveAttribute("data-scene-state", "ready", {
    timeout: 45000,
  });
  await expect(scene).toHaveAttribute("aria-hidden", "true");
  await expect(scene).toHaveCSS("pointer-events", "none");
  await expect(scene.locator(".cinematic-scene-poster")).toHaveCSS(
    "opacity",
    "0",
  );
  const canvas = scene.locator("canvas");
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveCSS("opacity", "1");
  const frame = await scene.boundingBox();
  const painted = await canvas.boundingBox();
  expect(frame).not.toBeNull();
  expect(painted).not.toBeNull();
  expect(painted!.width).toBeGreaterThan(10);
  expect(painted!.height).toBeGreaterThan(10);
  expect(painted!.width).toBeLessThanOrEqual(frame!.width + 1);
  expect(painted!.height).toBeLessThanOrEqual(frame!.height + 1);
  await expect
    .poll(
      async () => {
        const pixels = await sampleFrame(canvas);
        return pixels.bright > 30 && pixels.colored > 150;
      },
      { timeout: 20000 },
    )
    .toBe(true);
  return canvas;
}

test("actual WebGL renders all three home scenes and the catalog orbit", async ({
  page,
}, testInfo) => {
  test.skip(
    process.env.TAPLI_TEST_WEBGL !== "true" ||
      testInfo.project.name !== "desktop",
    "Run the isolated desktop renderer with TAPLI_TEST_WEBGL=true",
  );
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Retain frames only in this test so we can sample the drawing buffer
  // after presentation without changing the renderer delivered to users.
  await page.addInitScript(() => {
    // Capture the first handset texture only, even when the next scene preloads.
    const drawnIcons: string[] = [];
    Object.assign(window, { drawnIcons });
    let screen: HTMLCanvasElement | undefined;
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (
      image,
      ...args: number[]
    ) {
      Reflect.apply(draw, this, [image, ...args]);
      const { canvas } = this;
      if (
        canvas.width !== 768 ||
        canvas.height !== 1662 ||
        !(image instanceof HTMLImageElement)
      )
        return;
      const path = new URL(image.src).pathname;
      if (!path.startsWith("/artwork/app-icons/")) return;
      screen ??= canvas;
      if (canvas === screen) drawnIcons.push(path);
    };
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value(this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        if (type === "webgl2") {
          args[0] = {
            ...(args[0] as WebGLContextAttributes),
            preserveDrawingBuffer: true,
          };
        }
        return Reflect.apply(original, this, [type, ...args]);
      },
    });
  });
  // Only animate the visible hero briefly to keep the software GPU responsive.
  await page.setViewportSize({ width: 1120, height: 760 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/", { waitUntil: "networkidle" });
  for (const [chapter] of homeScenes) {
    await test.step(chapter, async () => {
      const scene = page.locator(
        `[data-cinema-chapter="${chapter}"] .cinematic-scene`,
      );
      await scene.evaluate((el) =>
        el.scrollIntoView({ behavior: "instant", block: "center" }),
      );
      const canvas = await checkScene(scene);
      if (chapter === "intro") {
        const drawn = await page.evaluate(
          () => Reflect.get(window, "drawnIcons") as string[],
        );
        expect(drawn.slice(0, 8)).toEqual(cinematicAppIcons);
        expect(drawn.slice(8)).toEqual(cinematicDockIcons);
        expect(new Set(drawn).size).toBe(12);
        const first = await sampleFrame(canvas);
        try {
          await page.emulateMedia({ reducedMotion: "no-preference" });
          await expect
            .poll(
              async () => {
                const next = await sampleFrame(canvas);
                return (
                  next.bright > 30 &&
                  next.colored > 150 &&
                  next.hash !== first.hash
                );
              },
              { timeout: 20000 },
            )
            .toBe(true);
        } finally {
          await page.emulateMedia({ reducedMotion: "reduce" });
        }
      }
    });
  }
  await expect(
    page.getByRole("link", { name: "Найти приложение", exact: true }),
  ).toBeEnabled();
  await page.goto("/catalog", { waitUntil: "networkidle" });
  await checkScene(page.locator(".cinema-route-backdrop .cinematic-scene"));
  await expect(
    page.getByRole("textbox", { name: "Найти приложение", exact: true }),
  ).toBeEnabled();
  expect(errors).toEqual([]);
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
