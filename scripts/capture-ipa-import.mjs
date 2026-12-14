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
    const response = await page.goto(`${baseURL}/tools/ipa-import.html`, {
      waitUntil: "networkidle",
    });
    if (
      response?.status() !== 200 ||
      !(await page.locator("#open-colab").isVisible())
    )
      throw new Error("IPA import page is unavailable");
    await page.evaluate(() => document.fonts.ready);
    if (
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      )
    )
      throw new Error(`Horizontal overflow at ${name} width`);
    await page.screenshot({
      path: `docs/design/16-ipa-import-${name}.png`,
      fullPage: true,
    });
    await page.close();
  }
} finally {
  await browser.close();
}
