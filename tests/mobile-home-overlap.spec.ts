import { expect, test } from "@playwright/test";

for (const width of [320, 390, 520, 640]) {
  test(`home artwork does not cover copy at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");

    await expect(async () => {
      const heroCopy = await page.locator(".hero-copy").boundingBox();
      const heroArt = await page.locator(".hero-art").boundingBox();
      expect(heroCopy).not.toBeNull();
      expect(heroArt).not.toBeNull();
      expect(heroArt!.y).toBeGreaterThan(heroCopy!.y + heroCopy!.height);

      const card = page.locator(".discovery-card");
      const paragraph = await card.locator("p").boundingBox();
      const link = card.getByRole("link", { name: "Посмотреть подборку" });
      const linkBox = await link.boundingBox();
      const icons = card.locator(".mini-icons .app-icon");
      await expect(icons).toHaveCount(3);
      expect(paragraph).not.toBeNull();
      expect(linkBox).not.toBeNull();
      await expect(link).toBeVisible();

      for (const icon of await icons.all()) {
        const box = await icon.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.y).toBeGreaterThanOrEqual(paragraph!.y + paragraph!.height);
        expect(box!.y + box!.height).toBeLessThanOrEqual(linkBox!.y);
      }
    }).toPass({ timeout: 5000 });
  });
}
