import { expect, test } from "@playwright/test";

test("RUTUBE provides a free official web option without enabling IPA", async ({
  page,
}) => {
  await page.goto("/install/rutube");
  await expect(page.locator("#install-button")).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(page.locator("#install-button")).not.toHaveAttribute("href");
  await expect(
    page.getByRole("link", { name: "Открыть RUTUBE в Safari" }),
  ).toHaveAttribute("href", "https://rutube.ru/");
  await expect(
    page.getByRole("link", { name: "Инструкция от RUTUBE" }),
  ).toHaveAttribute("href", "https://rutube.ru/info/rutubeapp/");
});

test("RUTUBE alternative does not appear on another app", async ({ page }) => {
  await page.goto("/install/roblox");
  await expect(
    page.getByRole("link", { name: "Открыть RUTUBE в Safari" }),
  ).toHaveCount(0);
});
