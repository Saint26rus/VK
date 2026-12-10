import { expect, test } from "@playwright/test";

test("owner RUTUBE button prepares a temporary manifest and then opens iOS", async ({
  page,
}) => {
  const ticket = "A".repeat(43);
  let requested = false;
  await page.route("**/api/install/sessions*", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { enabled: true } });
      return;
    }
    expect(route.request().postDataJSON()).toEqual({ appId: "rutube" });
    requested = true;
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
  const button = page.getByRole("button", { name: "Установить", exact: true });
  await expect(button).toBeEnabled();
  await button.click();
  const link = page.getByRole("link", { name: "Установить", exact: true });
  await expect(link).toHaveAttribute("href", /^itms-services:\/\//);
  expect(requested).toBe(true);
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
  const button = page.getByRole("button", { name: "Установить", exact: true });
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
