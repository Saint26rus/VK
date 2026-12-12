import { expect, test } from "@playwright/test";

test("account enables RUTUBE test action while preserving server-side authorization", async ({
  page,
}) => {
  await page.route("**/api/account", (route) =>
    route.fulfill({
      json: {
        profile: [],
        orders: [],
        trial: [],
        trialEnabled: false,
        trialEligible: true,
        otaEnabled: false,
        ownerPilotStatus: "DRIVE_UNAVAILABLE",
      },
    }),
  );
  let requested = false;
  await page.route("**/api/install/sessions", (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ appId: "rutube" });
    requested = true;
    return route.fulfill({
      status: 404,
      json: { code: "INSTALLATION_UNAVAILABLE" },
    });
  });
  await page.goto("/account");
  await expect(page.getByText("Тестовая установка RUTUBE 46.6")).toBeVisible();
  await expect(page.getByText("Диагностика: DRIVE_UNAVAILABLE")).toBeVisible();
  const button = page.getByRole("button", { name: "Подготовить установку" });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page.getByRole("status")).toContainText(
    "Сервер отклонил подготовку тестового манифеста",
  );
  await expect(button).toBeEnabled();
  expect(requested).toBe(true);
  await expect(
    page.getByRole("link", { name: "Установить", exact: true }),
  ).toHaveCount(0);
});

test("successful owner request provides a temporary iOS confirmation link", async ({
  page,
}) => {
  await page.route("**/api/account", (route) =>
    route.fulfill({
      json: {
        profile: [],
        orders: [],
        trial: [],
        trialEnabled: false,
        trialEligible: true,
        otaEnabled: false,
        ownerPilotStatus: "READY",
      },
    }),
  );
  await page.route("**/api/install/sessions", (route) => {
    expect(route.request().postDataJSON()).toEqual({ appId: "rutube" });
    const origin = new URL(route.request().url()).origin;
    const manifest =
      origin + "/api/install/manifest.plist?ticket=" + "A".repeat(43);
    return route.fulfill({
      json: {
        installUrl:
          "itms-services://?action=download-manifest&url=" +
          encodeURIComponent(manifest),
        expiresAt: new Date(Date.now() + 600000).toISOString(),
      },
    });
  });
  await page.goto("/account");
  await page.getByRole("button", { name: "Подготовить установку" }).click();
  await expect(
    page.getByRole("link", { name: "Установить", exact: true }),
  ).toHaveAttribute("href", /^itms-services:\/\//);
});
