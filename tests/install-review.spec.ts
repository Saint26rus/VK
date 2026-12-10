import { expect, test } from "@playwright/test";
import { apps } from "../src/lib/catalog";

test("free installation review lists all apps without payment", async ({
  page,
}) => {
  await page.goto("/review");
  await expect(
    page.getByRole("heading", { name: "Проверка установки" }),
  ).toBeVisible();
  await expect(page.locator(".review-app")).toHaveCount(apps.length);
  for (const app of apps) {
    await expect(
      page.getByRole("link", {
        name: `Проверить установку ${app.name}`,
        exact: true,
      }),
    ).toHaveAttribute("href", `/install/${app.id}`);
  }
  await expect(page.locator('a[href^="/checkout"]')).toHaveCount(0);
  const name = apps[0].name;
  await page
    .getByLabel(`Результат: ${name}`, { exact: true })
    .selectOption("passed");
  await expect(page.getByText(`Проверено: 1 из ${apps.length}`)).toBeVisible();
  await page.reload();
  await expect(
    page.getByLabel(`Результат: ${name}`, { exact: true }),
  ).toHaveValue("passed");
});
