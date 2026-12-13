import { expect, test } from "@playwright/test";
import { apps } from "../src/lib/catalog";

test("owner RUTUBE button prepares a temporary manifest and then opens iOS", async ({
  page,
}) => {
  const ticket = "A".repeat(43);
  let requested = false;
  let releasePreparation = () => {};
  const preparationPending = new Promise<void>((resolve) => {
    releasePreparation = resolve;
  });
  await page.route("**/api/install/sessions*", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { enabled: true } });
      return;
    }
    expect(route.request().postDataJSON()).toEqual({ appId: "rutube" });
    requested = true;
    await preparationPending;
    const origin = new URL(route.request().url()).origin;
    const manifest = origin + "/api/install/manifest.plist?ticket=" + ticket;
    await route.fulfill({
      json: {
        installUrl:
          "itms-services://?action=download-manifest&url=" +
          encodeURIComponent(manifest),
        expiresAt: new Date(Date.now() + 600000).toISOString(),
      },
    });
  });
  await page.goto("/install/rutube");
  const button = page.getByRole("button", {
    name: "Подготовить установку",
    exact: true,
  });
  await expect(button).toBeEnabled();
  await expect(page.locator('a[href^="itms-services:"]')).toHaveCount(0);
  await button.click();
  await expect(page.locator("#install-button")).toHaveText(
    "Готовим установку…",
  );
  await expect(page.locator("#install-button")).toBeDisabled();
  releasePreparation();
  const link = page.getByRole("link", { name: "Установить", exact: true });
  await expect(link).toHaveAttribute("href", /^itms-services:\/\//);
  expect(requested).toBe(true);
});

test("every catalog app follows prepare then install without preparing on page load", async ({
  page,
}) => {
  test.setTimeout(180000);
  let selectedApp = "";
  let preparations = 0;
  await page.route("**/api/install/sessions*", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "GET") {
      expect(url.searchParams.get("app")).toBe(selectedApp);
      await route.fulfill({ json: { enabled: true } });
      return;
    }
    expect(route.request().postDataJSON()).toEqual({ appId: selectedApp });
    preparations++;
    const manifest =
      url.origin + "/api/install/manifest.plist?ticket=" + "A".repeat(43);
    await route.fulfill({
      json: {
        installUrl:
          "itms-services://?action=download-manifest&url=" +
          encodeURIComponent(manifest),
        expiresAt: new Date(Date.now() + 600000).toISOString(),
      },
    });
  });
  for (const [index, app] of apps.entries()) {
    selectedApp = app.id;
    await page.goto(`/install/${app.id}`);
    const prepare = page.getByRole("button", {
      name: "Подготовить установку",
      exact: true,
    });
    await expect(prepare, app.id).toBeEnabled();
    expect(preparations, app.id).toBe(index);
    await expect(page.locator('a[href^="itms-services:"]')).toHaveCount(0);
    await prepare.click();
    await expect(
      page.getByRole("link", { name: "Установить", exact: true }),
      app.id,
    ).toHaveAttribute("href", /^itms-services:\/\//);
    expect(preparations, app.id).toBe(index + 1);
  }
});

test("an expired prepared link returns to preparation for the same app", async ({
  page,
}) => {
  let preparations = 0;
  await page.route("**/api/install/sessions*", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { enabled: true } });
      return;
    }
    expect(route.request().postDataJSON()).toEqual({ appId: "max" });
    preparations++;
    const origin = new URL(route.request().url()).origin;
    const manifest =
      origin + "/api/install/manifest.plist?ticket=" + "A".repeat(43);
    await route.fulfill({
      json: {
        installUrl:
          "itms-services://?action=download-manifest&url=" +
          encodeURIComponent(manifest),
        expiresAt: new Date(Date.now() + 1500).toISOString(),
      },
    });
  });
  await page.goto("/install/max");
  const prepare = page.getByRole("button", {
    name: "Подготовить установку",
    exact: true,
  });
  await prepare.click();
  await expect(
    page.getByRole("link", { name: "Установить", exact: true }),
  ).toHaveAttribute("href", /^itms-services:\/\//);
  await expect(prepare).toBeEnabled();
  await expect(page.locator('a[href^="itms-services:"]')).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Ссылка истекла");
  await expect(page.locator(".install-steps li").first()).toContainText(
    "Подготовить установку",
  );
  await expect(page.locator(".install-trial")).toHaveText("Доступ открыт");
  await prepare.click();
  await expect(
    page.getByRole("link", { name: "Установить", exact: true }),
  ).toHaveAttribute("href", /^itms-services:\/\//);
  expect(preparations).toBe(2);
});

test("anonymous users cannot activate owner test by visiting the install page", async ({
  page,
  request,
}) => {
  const response = await request.get("/api/install/sessions?app=rutube");
  expect(await response.json()).toEqual({ enabled: false });
  await page.goto("/install/rutube");
  await expect(page.locator("#install-button")).toHaveAttribute(
    "aria-disabled",
    "true",
  );
});

test("approved owner session requests the selected app, not RUTUBE", async ({
  page,
}) => {
  const appId = "vk-original";
  const ticket = "A".repeat(43);
  let requested = false;
  await page.route("**/api/install/sessions*", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "GET") {
      expect(url.searchParams.get("app")).toBe(appId);
      await route.fulfill({ json: { enabled: true } });
      return;
    }
    expect(route.request().postDataJSON()).toEqual({ appId });
    requested = true;
    const manifest =
      url.origin + "/api/install/manifest.plist?ticket=" + ticket;
    await route.fulfill({
      json: {
        installUrl:
          "itms-services://?action=download-manifest&url=" +
          encodeURIComponent(manifest),
        expiresAt: new Date(Date.now() + 600000).toISOString(),
      },
    });
  });
  await page.goto(`/install/${appId}`);
  const button = page.getByRole("button", {
    name: "Подготовить установку",
    exact: true,
  });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(
    page.getByRole("link", { name: "Установить", exact: true }),
  ).toHaveAttribute("href", /^itms-services:\/\//);
  expect(requested).toBe(true);
});

test("nonapproved application remains closed even when its page exists", async ({
  request,
  page,
}) => {
  const response = await request.get("/api/install/sessions?app=vk-original");
  expect(await response.json()).toEqual({ enabled: false });
  await page.goto("/install/vk-original");
  await expect(page.locator("#install-button")).toHaveAttribute(
    "aria-disabled",
    "true",
  );
});
