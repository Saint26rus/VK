import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

// Review the real site's photographic low-power path without saturating the
// headless software GPU. Actual Three.js frames are captured separately.
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const output =
  process.env.MOTION_REVIEW_OUTPUT || "/workspace/tapli-motion-preview.webm";
await mkdir("/tmp/tapli-motion-video", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-webgl"],
});
const context = await browser.newContext({
  viewport: { width: 1100, height: 800 },
  deviceScaleFactor: 1,
  reducedMotion: "no-preference",
  recordVideo: {
    dir: "/tmp/tapli-motion-video",
    size: { width: 1100, height: 800 },
    fps: 25,
  },
});
try {
  const page = await context.newPage();
  await page.goto(base, { waitUntil: "networkidle" });
  await page
    .locator('.hero .cinematic-scene[data-scene-state="photographic"]')
    .waitFor();
  await page.mouse.move(900, 260);
  await page.waitForTimeout(1400);
  await page.mouse.move(700, 420, { steps: 24 });
  await page.waitForTimeout(900);
  for (const chapter of ["discover", "install"]) {
    await page
      .locator(`[data-cinema-chapter="${chapter}"]`)
      .evaluate((element) =>
        element.scrollIntoView({ behavior: "smooth", block: "center" }),
      );
    await page.waitForTimeout(2400);
  }
  await page.goto(base + "/catalog", { waitUntil: "networkidle" });
  await page.locator(".catalog-card").first().scrollIntoViewIfNeeded();
  const card = page.locator(".catalog-card").first();
  const box = await card.boundingBox();
  if (box)
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.3, {
      steps: 20,
    });
  await page.waitForTimeout(900);
  await page.evaluate(() => window.scrollBy({ top: 420, behavior: "smooth" }));
  await page.waitForTimeout(1600);
  const video = page.video();
  await context.close();
  await video.saveAs(output);
  console.log("Saved motion review:", output);
} finally {
  await context.close();
  await browser.close();
}
