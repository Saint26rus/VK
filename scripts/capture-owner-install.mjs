import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

// Render the owner-authorized state without a real login or live ticket.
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
    await page.route("**/api/install/sessions?app=vk-original", (route) =>
      route.fulfill({ json: { enabled: true } }),
    );
    const response = await page.goto(`${baseURL}/install/vk-original`, {
      waitUntil: "networkidle",
    });
    const button = page.getByRole("button", {
      name: "Подготовить установку",
      exact: true,
    });
    if (response?.status() !== 200 || !(await button.isEnabled()))
      throw new Error("Owner installation state unavailable");
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: `docs/design/18-owner-install-${name}.png`,
      fullPage: true,
    });
    await page.close();
  }
} finally {
  await browser.close();
}
