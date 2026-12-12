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
    const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    if (real3D) {
      for (const [chapter, number, name] of [
        ["intro", 40, "phone"],
        ["discover", 41, "orbit"],
        ["install", 42, "installer"],
      ]) {
        const section = page.locator(`[data-cinema-chapter="${chapter}"]`);
        if (chapter !== "intro") await section.scrollIntoViewIfNeeded();
        await section
          .locator(
            '.cinematic-scene:is([data-scene-state="ready"], [data-scene-state="photographic"])',
          )
          .waitFor({ timeout: 60000 });
        await page.screenshot({
          path: `${directory}/${number}-studio-${name}-${view}.png`,
          timeout: 60000,
        });
      }
    } else {
      await page
        .locator('.hero .cinematic-scene[data-scene-state="photographic"]')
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
  `Captured ${real3D ? "actual WebGL studio scenes" : "photographic fallback and original imagery"}.`,
);
