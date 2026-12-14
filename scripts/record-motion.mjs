import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";

const baseURL = process.env.BASE_URL || "http://127.0.0.1:3000";
const output = "docs/design/08-interactions.mp4";
await mkdir("/tmp/applo-recordings", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "no-preference",
    recordVideo: {
      dir: "/tmp/applo-recordings",
      size: { width: 1280, height: 900 },
    },
  });
  const page = await context.newPage();
  await page.goto(baseURL, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
  const hero = await page.locator(".hero").boundingBox();
  if (!hero) throw new Error("Hero not found");
  for (const [x, y] of [
    [0.35, 0.35],
    [0.85, 0.7],
    [0.7, 0.25],
    [0.25, 0.75],
  ]) {
    await page.mouse.move(hero.x + hero.width * x, hero.y + hero.height * y, {
      steps: 22,
    });
    await page.waitForTimeout(300);
  }
  const scroll = (target) =>
    page.evaluate(async (to) => {
      const from = window.scrollY;
      const start = performance.now();
      await new Promise((resolve) => {
        const step = (now) => {
          const progress = Math.min(1, (now - start) / 1300);
          const eased = 1 - (1 - progress) ** 3;
          window.scrollTo({
            top: from + (to - from) * eased,
            behavior: "instant",
          });
          if (progress < 1) requestAnimationFrame(step);
          else resolve();
        };
        requestAnimationFrame(step);
      });
    }, target);
  await scroll(500);
  await page.locator(".app-row-main").first().hover();
  await page.waitForTimeout(600);
  await scroll(920);
  await page.locator(".category-tile").first().hover();
  await page.waitForTimeout(600);
  await scroll(0);
  await page.mouse.move(20, 120, { steps: 15 });
  await page.waitForTimeout(600);
  const video = page.video();
  await context.close();
  const input = await video.path();
  const result = spawnSync(
    "ffmpeg",
    [
      "-y",
      "-loglevel",
      "error",
      "-i",
      input,
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "24",
      "-movflags",
      "+faststart",
      output,
    ],
    { stdio: "inherit" },
  );
  if (result.status !== 0) throw new Error("ffmpeg conversion failed");
  console.log(`Recorded interaction preview: ${output}`);
} finally {
  await browser.close();
}
