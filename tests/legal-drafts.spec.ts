import { expect, test } from "@playwright/test";

test("legal drafts are accessible without inventing operator details", async ({
  page,
}) => {
  await page.goto("/catalog");
  for (const [slug, heading] of [
    ["terms", "Условия использования"],
    ["privacy", "Обработка персональных данных"],
    ["payments", "Оплата и возвраты"],
    ["contacts", "Контакты и реквизиты"],
  ]) {
    await expect(
      page.locator("footer").getByRole("link", { name: heading, exact: true }),
    ).toHaveAttribute("href", `/legal/${slug}`);
    await page.goto(`/legal/${slug}`);
    await expect(
      page.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
    await expect(page.getByText("ПРОЕКТ · НЕ ВСТУПИЛ В СИЛУ")).toBeVisible();
    await page.goto("/catalog");
  }
  await page.goto("/legal/contacts");
  await expect(page.getByText(/ИНН: не указан/)).toBeVisible();
});
