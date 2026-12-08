import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const baseURL = process.env.BASE_URL || "http://127.0.0.1:3000";
await mkdir("docs/design", { recursive: true });
try {
  for (const [name, viewport] of [
    ["desktop", { width: 1440, height: 1100 }],
    ["mobile", { width: 390, height: 844 }],
  ]) {
    const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
    await page.goto(`${baseURL}/tools/info-plist.html`, {
      waitUntil: "networkidle",
    });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: `docs/design/13-info-plist-${name}.png`,
      fullPage: true,
    });
    if (name === "desktop" && process.env.IPA_CAPTURE_SAMPLE) {
      await page
        .locator("#ipa-files")
        .setInputFiles(process.env.IPA_CAPTURE_SAMPLE);
      await page.locator("#extract").click();
      await page.locator("#download-all").waitFor({ state: "visible" });
      await page.screenshot({
        path: "docs/design/13-info-plist-result.png",
        fullPage: true,
      });
    }
    await page.close();
  }
} finally {
  await browser.close();
}
