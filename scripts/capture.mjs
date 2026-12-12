import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.BASE_URL || "http://127.0.0.1:3000";
const output = "docs/design";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  const desktop = await browser.newPage({
    viewport: { width: 1440, height: 1100 },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });
  await desktop.goto(baseURL, { waitUntil: "networkidle" });
  await desktop.evaluate(() => document.fonts.ready);
  await desktop.screenshot({
    path: `${output}/01-home-desktop.png`,
    fullPage: true,
  });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  await page.goto(baseURL, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${output}/01-home-mobile.png` });
  for (const [name, path] of [
    ["02-catalog", "/catalog"],
    ["03-app", "/apps/snapchat"],
  ]) {
    await page.goto(baseURL + path, { waitUntil: "networkidle" });
    await page.screenshot({
      path: `${output}/${name}-mobile.png`,
      fullPage: true,
    });
    if (name === "03-app") {
      await page.locator(".purchase-panel").scrollIntoViewIfNeeded();
      await page.screenshot({
        path: `${output}/15-install-entry-mobile.png`,
      });
    }
  }
  await page.evaluate(() => {
    localStorage.setItem(
      "applo.cart.v1",
      JSON.stringify(["snapchat", "rutube"]),
    );
    localStorage.setItem(
      "applo.demo-orders.v1",
      JSON.stringify([
        {
          id: "DEMO-PREVIEW",
          createdAt: "2026-12-08T12:00:00Z",
          appIds: ["snapchat", "rutube"],
          progress: { snapchat: 1, rutube: 0 },
        },
      ]),
    );
  });
  for (const [name, path] of [
    ["04-checkout", "/checkout"],
    ["05-orders", "/orders"],
    ["06-guide", "/guide/DEMO-PREVIEW/snapchat"],
    ["07-help", "/help"],
  ]) {
    await page.goto(baseURL + path, { waitUntil: "networkidle" });
    await page.screenshot({
      path: `${output}/${name}-mobile.png`,
      fullPage: true,
    });
  }
  const demoState = await page.evaluate(() => ({
    cart: localStorage.getItem("applo.cart.v1"),
    orders: localStorage.getItem("applo.demo-orders.v1"),
  }));
  await desktop.evaluate((state) => {
    localStorage.setItem("applo.cart.v1", state.cart || "[]");
    localStorage.setItem("applo.demo-orders.v1", state.orders || "[]");
  }, demoState);
  for (const [name, path] of [
    ["04-checkout", "/checkout"],
    ["06-guide", "/guide/DEMO-PREVIEW/snapchat"],
  ]) {
    await desktop.goto(baseURL + path, { waitUntil: "networkidle" });
    await desktop.screenshot({
      path: `${output}/${name}-desktop.png`,
      fullPage: true,
    });
  }
  await desktop.goto(baseURL + "/trial?app=capcut", {
    waitUntil: "networkidle",
  });
  await desktop.getByRole("checkbox").check();
  await desktop.screenshot({
    path: `${output}/10-trial-choice-desktop.png`,
    fullPage: true,
  });
  await page.goto(baseURL + "/trial?app=capcut", { waitUntil: "networkidle" });
  await page.getByRole("checkbox").check();
  await page.locator(".trial-summary").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${output}/10-trial-summary-mobile.png` });
  await desktop
    .getByRole("button", { name: "Оформить пробный демозаказ" })
    .click();
  await desktop.getByText("Бесплатно · 0 ₽", { exact: true }).waitFor();
  await desktop.screenshot({
    path: `${output}/11-trial-order-desktop.png`,
    fullPage: true,
  });
  await desktop.evaluate(() => localStorage.clear());
  await desktop.goto(baseURL + "/catalog", { waitUntil: "networkidle" });
  await desktop.screenshot({
    path: `${output}/12-catalog-desktop.png`,
    fullPage: true,
  });
  await page.evaluate(() => localStorage.clear());
  await page.goto(baseURL + `/catalog?category=${encodeURIComponent("ИИ")}`, {
    waitUntil: "networkidle",
  });
  await page.locator(".catalog-group-head").evaluate((element) => {
    const headerHeight =
      document.querySelector(".site-header")?.getBoundingClientRect().height ||
      0;
    window.scrollTo({
      top:
        window.scrollY +
        element.getBoundingClientRect().top -
        headerHeight -
        24,
      behavior: "instant",
    });
  });
  await page.screenshot({
    path: `${output}/12-catalog-mobile.png`,
    fullPage: false,
  });
  console.log("Captured 15 screens in docs/design.");
} finally {
  await browser.close();
}
