import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    ...(process.env.CINEMA_WEBGL === "true"
      ? [
          "--use-gl=angle",
          "--use-angle=swiftshader",
          "--enable-unsafe-swiftshader",
        ]
      : ["--disable-webgl"]),
  ],
});
await mkdir("docs/design", { recursive: true });
try {
  for (const [view, viewport] of [
    ["desktop", { width: 1440, height: 1000 }],
    ["mobile", { width: 390, height: 844 }],
  ]) {
    const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/account", (route) =>
      route.fulfill({
        status: 401,
        json: { code: "SIGN_IN_REQUIRED", signupEnabled: true },
      }),
    );
    await page.route("**/api/installer", (route) =>
      route.fulfill({
        json: {
          enabled: true,
          authenticated: true,
          maxFileBytes: 1000000000,
          chunkBytes: 8388608,
          retentionMinutes: 60,
          upload: null,
        },
      }),
    );
    await page.route("**/api/install/sessions*", (route) =>
      route.fulfill({ json: { enabled: true } }),
    );
    for (const [stage, path] of [
      ["23-cinematic-home", "/"],
      ["24-cinematic-catalog", "/catalog"],
      ["25-cinematic-installer", "/installer"],
      ["26-cinematic-account", "/account"],
      ["27-cinematic-help", "/help"],
      ["28-cinematic-detail", "/apps/max"],
      ["29-cinematic-install", "/install/max"],
      ["30-cinematic-legal", "/legal"],
    ]) {
      const response = await page.goto(base + path, {
        waitUntil: "networkidle",
      });
      if (response?.status() !== 200)
        throw new Error("Unavailable route " + path);
      await page.evaluate(() => document.fonts.ready);
      await page
        .locator(".cinematic-scene")
        .first()
        .waitFor({ state: "attached" });
      await page
        .waitForFunction(
          () =>
            [...document.querySelectorAll(".cinematic-scene")].some(
              (el) => el.dataset.sceneState !== "poster",
            ),
          {},
          { timeout: 20000 },
        )
        .catch(() => undefined);
      await page.screenshot({
        path: `docs/design/${stage}-${view}.png`,
        fullPage: false,
      });
      if (path === "/") {
        await page
          .locator('[data-cinema-chapter="discover"]')
          .scrollIntoViewIfNeeded();
        await page.screenshot({
          path: `docs/design/23-cinematic-orbit-${view}.png`,
          fullPage: false,
        });
      }
    }
    if (errors.length) throw new Error(errors.join("\n"));
    await page.close();
  }
} finally {
  await browser.close();
}
