import { expect, test } from "@playwright/test";

test("account exposes RUTUBE test separately from paid and free delivery", async ({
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
  await page.goto("/account");
  await expect(page.getByText("Тестовая установка RUTUBE 46.6")).toBeVisible();
  await expect(page.getByText("Диагностика: DRIVE_UNAVAILABLE")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Открыть установку RUTUBE" }),
  ).toHaveAttribute("href", "/install/rutube");
  await expect(
    page.getByRole("button", { name: "Установить на iPhone" }),
  ).toBeDisabled();
});
