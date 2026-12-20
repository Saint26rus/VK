import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const directory = "docs/design";
const real3D = process.env.CAPTURE_WEBGL === "true";
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    ...(real3D
      ? [
          "--use-gl=angle",
          "--use-angle=swiftshader",
          "--enable-unsafe-swiftshader",
        ]
      : ["--disable-webgl"]),
  ],
});
try {
  for (const [view, viewport] of [
    ["desktop", { width: 1440, height: 1000 }],
    ["mobile", { width: 390, height: 844 }],
  ]) {
    const page = await browser.newPage({
      viewport,
      reducedMotion: real3D && view === "mobile" ? "no-preference" : "reduce",
      deviceScaleFactor: real3D && view === "mobile" ? 2 : 1,
      isMobile: view === "mobile",
      hasTouch: view === "mobile",
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    if (real3D) {
      for (const [chapter, number, name] of [
        ["intro", 48, "phone"],
        ["discover", 49, "orbit"],
        ["install", 50, "installer"],
      ]) {
        const section = page.locator(`[data-cinema-chapter="${chapter}"]`);
        if (chapter !== "intro")
          await section.evaluate((el) =>
            window.scrollTo({
              top: el.getBoundingClientRect().top + scrollY - 70,
              behavior: "instant",
            }),
          );
        await section
          .locator('.cinematic-scene[data-scene-state="ready"]')
          .waitFor({ timeout: 60000 });
        await section
          .locator(".cinematic-scene-poster")
          .evaluate(async (poster) => {
            await Promise.all(
              poster.getAnimations().map((animation) => animation.finished),
            );
          });
        await page.screenshot({
          path: `${directory}/${number}-titanium-${name}-${view}.png`,
          timeout: 60000,
        });
      }
    } else {
      await page
        .locator('.hero .cinematic-scene[data-scene-state="fallback"]')
        .waitFor();
      await page.screenshot({
        path: `${directory}/43-studio-photo-${view}.png`,
      });
      await page.goto(base + "/catalog", { waitUntil: "networkidle" });
      await page.locator(".catalog-card").first().scrollIntoViewIfNeeded();
      await page.screenshot({
        path: `${directory}/44-image-depth-${view}.png`,
      });
    }
    if (errors.length) throw new Error(errors.join("\n"));
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(
  `Captured ${real3D ? "desktop WebGL and mobile 3D layers" : "photographic fallback and original imagery"}.`,
);
