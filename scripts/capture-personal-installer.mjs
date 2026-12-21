import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

// UI sketches use a mock account and synthetic tickets, never live credentials.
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
    await page.route("**/api/installer", (route) =>
      route.fulfill({
        json: {
          enabled: true,
          authenticated: true,
          maxFileBytes: 1_000_000_000,
          chunkBytes: 8 * 1024 * 1024,
          retentionMinutes: 60,
          upload: null,
        },
      }),
    );
    let response = await page.goto(`${baseURL}/installer`, {
      waitUntil: "networkidle",
    });
    if (response?.status() !== 200)
      throw new Error("Installer page unavailable");
    await page.getByLabel("Выбрать IPA-файл", { exact: true }).setInputFiles({
      name: "Моё приложение.ipa",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(24_500_000),
    });
    await page.getByRole("checkbox").check();
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      return document.fonts.ready;
    });
    await page.screenshot({
      path: `docs/design/20-personal-installer-${name}.png`,
      fullPage: true,
    });
    response = await page.goto(`${baseURL}/legal`, {
      waitUntil: "networkidle",
    });
    if (response?.status() !== 200) throw new Error("Legal hub unavailable");
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: `docs/design/21-service-documents-${name}.png`,
      fullPage: true,
    });
    await page.route("**/api/install/sessions*", (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ json: { enabled: true } });
      return route.fulfill({
        json: {
          installUrl:
            "itms-services://?action=download-manifest&url=" +
            encodeURIComponent(
              baseURL + "/api/install/manifest.plist?ticket=" + "A".repeat(43),
            ),
          expiresAt: new Date(Date.now() + 600000).toISOString(),
        },
      });
    });
    await page.goto(`${baseURL}/install/max`, { waitUntil: "networkidle" });
    await page
      .getByRole("button", { name: "Подготовить установку", exact: true })
      .waitFor();
    await page.screenshot({
      path: `docs/design/22-prepare-install-${name}.png`,
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Подготовить установку", exact: true })
      .click();
    await page.getByRole("link", { name: "Установить", exact: true }).waitFor();
    await page.screenshot({
      path: `docs/design/22-ready-install-${name}.png`,
      fullPage: true,
    });
    await page.close();
  }
} finally {
  await browser.close();
}
