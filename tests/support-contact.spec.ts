import { expect, test } from "@playwright/test";

const email = "help.tapli@mail.ru";

test("Tapli publishes a consistent support address", async ({ page }) => {
  for (const route of ["/help", "/legal"]) {
    await page.goto(route);
    const link = page
      .locator("main")
      .getByRole("link", { name: email, exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", `mailto:${email}`);
  }
  await expect(
    page.locator("footer").getByRole("link", { name: email }),
  ).toHaveAttribute("href", `mailto:${email}`);
});
