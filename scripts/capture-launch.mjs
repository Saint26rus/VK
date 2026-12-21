import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const output = "docs/design";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-webgl"],
});
try {
  for (const [view, viewport] of [
    ["mobile", { width: 390, height: 844 }],
    ["desktop", { width: 1440, height: 1000 }],
  ]) {
    const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // Review fixtures contain no customer account or installation credentials.
    await page.route("**/api/account", (route) =>
      route.fulfill({
        status: 401,
        json: { code: "SIGN_IN_REQUIRED", signupEnabled: true },
      }),
    );
    await page.route("**/api/account/recovery", (route) =>
      route.fulfill({ json: { enabled: true, ready: false } }),
    );
    for (const [name, path] of [
      ["34-launch-home", "/"],
      ["35-original-catalog", "/catalog"],
      ["36-launch-account", "/account"],
      ["37-launch-checkout", "/checkout"],
      ["38-launch-help", "/help"],
    ]) {
      await page.goto(base + path, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      if (path === "/account")
        await page
          .getByRole("button", { name: "Забыли пароль?", exact: true })
          .waitFor();
      await page.screenshot({
        path: `${output}/${name}-${view}.png`,
        animations: "disabled",
      });
      if (path === "/catalog") {
        await page.evaluate(() =>
          localStorage.setItem(
            "applo.cart.v1",
            JSON.stringify(["max", "vk-original"]),
          ),
        );
        await page.locator(".catalog-card").first().scrollIntoViewIfNeeded();
        await page.screenshot({
          path: `${output}/35-original-cards-${view}.png`,
          animations: "disabled",
        });
      }
    }
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.locator(".site-footer").scrollIntoViewIfNeeded();
    const pause = page.getByRole("button", {
      name: "Остановить анимацию",
      exact: true,
    });
    await pause.click();
    await page.screenshot({
      path: `${output}/39-footer-motion-${view}.png`,
      animations: "disabled",
    });
    if (errors.length) throw new Error(errors.join("\n"));
    await page.close();
  }
} finally {
  await browser.close();
}
console.log("Captured current storefront review screens in docs/design/34–39.");
