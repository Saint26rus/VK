import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const baseURL = process.env.BASE_URL || "http://127.0.0.1:3000";
await mkdir("docs/design", { recursive: true });
try {
  for (const [route, heading, viewport, output] of [
    [
      `/catalog?category=${encodeURIComponent("Финансы")}`,
      "Каталог приложений",
      { width: 1440, height: 1100 },
      "17-new-apps-desktop.png",
    ],
    [
      "/apps/yandex-pay",
      "Яндекс Пэй",
      { width: 390, height: 844 },
      "17-new-app-mobile.png",
    ],
  ]) {
    const page = await browser.newPage({
      viewport,
      locale: "ru-RU",
      reducedMotion: "reduce",
    });
    const response = await page.goto(`${baseURL}${route}`, {
      waitUntil: "networkidle",
    });
    if (
      response?.status() !== 200 ||
      !(await page
        .getByRole("heading", { level: 1, name: heading, exact: true })
        .isVisible())
    )
      throw new Error(`New-app screen unavailable: ${route}`);
    if (!(await page.locator(".app-icon-artwork").count()))
      throw new Error(`New artwork missing: ${route}`);
    await page.evaluate(() => document.fonts.ready);
    if (
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      )
    )
      throw new Error(`Horizontal overflow at ${viewport.width}px`);
    await page.screenshot({ path: `docs/design/${output}`, fullPage: true });
    await page.close();
  }
} finally {
  await browser.close();
}
