import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
await mkdir("docs/design", { recursive: true });
try {
  for (const [name, viewport] of [
    ["desktop", { width: 1440, height: 1000 }],
    ["mobile", { width: 390, height: 844 }],
  ]) {
    if (process.env.REALISM_QUICK === "true" && name !== "desktop") continue;
    const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL || "http://127.0.0.1:3000/", {
      waitUntil: "networkidle",
    });
    for (const [chapter, stage] of [
      ["intro", "31-realistic-phone"],
      ["discover", "32-realistic-orbit"],
      ["install", "33-realistic-ipa"],
    ]) {
      if (process.env.REALISM_QUICK === "true" && chapter !== "intro") continue;
      const section = page.locator(`[data-cinema-chapter="${chapter}"]`);
      if (chapter !== "intro") await section.scrollIntoViewIfNeeded();
      await section
        .locator(
          '.cinematic-scene:is([data-scene-state="ready"], [data-scene-state="photographic"])',
        )
        .waitFor({ timeout: 60000 });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `docs/design/${stage}-${name}.png`,
        timeout: 60000,
      });
    }
    await page
      .getByRole("link", { name: "Найти приложение", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "Каталог приложений", exact: true })
      .waitFor();
    if (errors.length) throw new Error(errors.join("\n"));
    await page.close();
  }
} finally {
  await browser.close();
}
