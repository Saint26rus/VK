import { chromium } from "@playwright/test";
import { readFile, mkdir } from "node:fs/promises";

// Use a signed local fixture here, never a customer's active installation link.
const fragmentFile = process.env.INSTALL_CAPTURE_LINK;
if (!fragmentFile)
  throw new Error("INSTALL_CAPTURE_LINK fixture path required");
const fixture = new URL((await readFile(fragmentFile, "utf8")).trim());
const baseURL = process.env.BASE_URL || "http://127.0.0.1:3000";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
await mkdir("docs/design", { recursive: true });
try {
  for (const [name, viewport] of [
    ["desktop", { width: 1440, height: 1100 }],
    ["mobile", { width: 390, height: 844 }],
  ]) {
    const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
    await page.goto(baseURL + fixture.pathname + fixture.hash, {
      waitUntil: "networkidle",
    });
    await page.locator('#install-status[data-state="ready"]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: `docs/design/14-install-${name}.png`,
      fullPage: true,
    });
    await page.close();
  }
} finally {
  await browser.close();
}
