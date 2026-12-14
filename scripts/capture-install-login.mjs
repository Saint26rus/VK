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
    await page.route("**/api/install/sessions?app=max", (route) =>
      route.fulfill({ json: { enabled: false, reason: "SIGN_IN_REQUIRED" } }),
    );
    const response = await page.goto(`${baseURL}/install/max`, {
      waitUntil: "networkidle",
    });
    const signIn = page.getByRole("link", {
      name: "Войти и проверить доступ",
      exact: true,
    });
    if (response?.status() !== 200 || !(await signIn.isVisible()))
      throw new Error("Installation sign-in recovery unavailable");
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: `docs/design/19-install-login-${name}.png`,
      fullPage: true,
    });
    await page.close();
  }
} finally {
  await browser.close();
}
