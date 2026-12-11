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
      // The new product scene can precede the copy; neither may cover the other.
      const separated =
        heroArt!.y + heroArt!.height <= heroCopy!.y + 1 ||
        heroCopy!.y + heroCopy!.height <= heroArt!.y + 1;
      expect(separated).toBe(true);
      const action = page.getByRole("link", {
        name: "Найти приложение",
        exact: true,
      });
      const actionBox = await action.boundingBox();
      expect(actionBox).not.toBeNull();
      await expect(action).toBeVisible();
      expect(actionBox!.x).toBeGreaterThanOrEqual(0);
      expect(actionBox!.x + actionBox!.width).toBeLessThanOrEqual(width + 1);
      expect(
        actionBox!.y >= heroArt!.y + heroArt!.height - 1 ||
          actionBox!.y + actionBox!.height <= heroArt!.y + 1,
      ).toBe(true);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    }).toPass({ timeout: 5000 });
  });
}
