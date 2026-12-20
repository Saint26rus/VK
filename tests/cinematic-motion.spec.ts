import { expect, test } from "@playwright/test";
import { CameraAxis, frameSeconds } from "../src/lib/cinematic-motion";

test("camera follows swipes consistently across frame rates without a resume jump", () => {
  const follow = (hz: number) => {
    const axis = new CameraAxis();
    let position = 0;
    for (let frame = 1; frame <= hz / 6; frame++) {
      const dt = frameSeconds(((frame - 1) * 1000) / hz, (frame * 1000) / hz);
      const next = axis.follow(1, dt, 10);
      expect(next).toBeGreaterThan(position);
      expect(next).toBeLessThan(1);
      position = next;
    }
    expect(axis.follow(-1, frameSeconds(null, 9000), 10)).toBeCloseTo(
      position,
      10,
    );
    // Momentum continues briefly after a swipe reverses.
    expect(axis.follow(-1, 1 / 120, 10)).toBeGreaterThan(position);
    return position;
  };
  expect(follow(30)).toBeCloseTo(follow(60), 10);
  expect(follow(60)).toBeCloseTo(follow(120), 10);
  expect(frameSeconds(400, 395)).toBe(0);
  expect(frameSeconds(100, 5200)).toBeCloseTo(1 / 24);
});

test("the fallback artwork moves only while visible and follows the motion setting", async ({
  page,
  isMobile,
}) => {
  if (isMobile)
    await page.route("**/face-layer.webp", (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const scene = page.locator(".hero .cinematic-scene");
  const photo = scene.locator(".cinematic-poster-photo-wrap");
  await expect(scene).toHaveAttribute(
    "data-presentation",
    isMobile ? "layers" : "webgl",
  );
  await expect(scene).toHaveAttribute("data-scene-state", "fallback", {
    timeout: 15000,
  });
  await expect(scene.locator("canvas")).toHaveCount(0);
  await expect(scene).toHaveAttribute("data-motion-visible", "true");
  await expect(photo).toHaveCSS("animation-play-state", "running");
  const first = await photo.evaluate(
    (element) => getComputedStyle(element).transform,
  );
  if (page.viewportSize()!.width > 1000) {
    const initialDepth = await photo.evaluate(
      (element) => getComputedStyle(element).translate,
    );
    await page.mouse.move(1100, 250);
    await expect
      .poll(() =>
        photo.evaluate((element) => getComputedStyle(element).translate),
      )
      .not.toBe(initialDepth);
  }
  await expect
    .poll(() =>
      photo.evaluate((element) => getComputedStyle(element).transform),
    )
    .not.toBe(first);
  const heading = page.getByRole("heading", { level: 1 });
  const before = await heading.boundingBox();
  await page.waitForTimeout(300);
  const after = await heading.boundingBox();
  expect(Math.abs(after!.x - before!.x)).toBeLessThan(0.5);
  expect(Math.abs(after!.y - before!.y)).toBeLessThan(0.5);

  await page
    .locator('[data-cinema-chapter="install"]')
    .scrollIntoViewIfNeeded();
  await expect(scene).toHaveAttribute("data-motion-visible", "false");
  await expect(photo).toHaveCSS("animation-play-state", "paused");
  await page
    .getByRole("button", { name: "Остановить анимацию", exact: true })
    .click();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(scene).toHaveAttribute("data-motion-visible", "true");
  await expect(photo).toHaveCSS("animation-play-state", "paused");
  const paused = await photo.evaluate(
    (element) => getComputedStyle(element).transform,
  );
  await page.waitForTimeout(300);
  expect(
    await photo.evaluate((element) => getComputedStyle(element).transform),
  ).toBe(paused);
  await page
    .getByRole("button", { name: "Включить анимацию", exact: true })
    .click();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(photo).toHaveCSS("animation-play-state", "running");
  if (page.viewportSize()!.width < 761) {
    // Sample extrema after normal playback checks: script playback controls
    // override the CSS play-state, so they must not affect the pause scenario.
    await page.reload({ waitUntil: "networkidle" });
    await expect(photo).toHaveCSS("animation-play-state", "running");
    const poses = await photo.evaluate((element) => {
      const animation = element
        .getAnimations()
        .find(
          (item) =>
            (item as CSSAnimation).animationName ===
            "cinema-poster-phone-drift",
        )!;
      const header = document
        .querySelector(".site-header")!
        .getBoundingClientRect();
      const copy = document
        .querySelector(".cinema-intro .cinema-kicker")!
        .getBoundingClientRect();
      const samples = [0, 0.5].map((phase) => {
        animation.pause();
        animation.currentTime =
          Number(animation.effect!.getTiming().duration) * phase;
        const bounds = element.getBoundingClientRect();
        return {
          top: bounds.top - header.bottom,
          bottom: copy.top - bounds.bottom,
        };
      });
      return samples;
    });
    for (const pose of poses) {
      expect(pose.top).toBeGreaterThan(4);
      expect(pose.bottom).toBeGreaterThan(8);
    }
  }
});

test("touch scenes orbit without WebGL, video or live filters and stop offscreen", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "Touch renderer");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const scene = page.locator("#cinema-discover .cinematic-scene");
  await scene.scrollIntoViewIfNeeded();
  await expect(scene).toHaveAttribute("data-presentation", "layers");
  await expect(scene).toHaveAttribute("data-scene-state", "ready");
  await expect(scene.locator(".compact-stage")).toHaveCSS("opacity", "1");
  await expect(
    page.locator(".cinematic-scene :is(canvas,video,.cinema-lights svg)"),
  ).toHaveCount(0);
  await expect(scene.locator(".cinematic-scene-light")).toHaveCSS(
    "filter",
    "none",
  );
  const tiles = scene.locator(".compact-tile");
  await expect(tiles).toHaveCount(7);
  const sources = await tiles.evaluateAll((nodes) =>
    nodes.map((node) => (node as HTMLImageElement).src),
  );
  expect(new Set(sources).size).toBe(7);
  const x = async () => (await tiles.first().boundingBox())!.x;
  const start = await x();
  await expect
    .poll(async () => Math.abs((await x()) - start))
    .toBeGreaterThan(1);
  const spoke = scene.locator(".compact-spoke").first();
  const installer = page.locator(".cinema-install");
  await installer.scrollIntoViewIfNeeded();
  await expect(spoke).toHaveCSS("animation-play-state", "paused");
  await expect(installer.locator(".compact-check")).toHaveCSS(
    "animation-play-state",
    "running",
  );
  await expect(installer.locator(".compact-set > *")).toHaveCount(3);
  await expect(
    installer.locator(".compact-handset, .compact-file, .compact-check"),
  ).toHaveCount(3);
  await scene.scrollIntoViewIfNeeded();
  await expect(spoke).toHaveCSS("animation-play-state", "running");
  await page
    .getByRole("button", { name: "Остановить анимацию", exact: true })
    .click();
  await scene.scrollIntoViewIfNeeded();
  await expect(spoke).toHaveCSS("animation-play-state", "paused");
  const frozen = await x();
  await page.waitForTimeout(300);
  expect(await x()).toBeCloseTo(frozen, 1);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(scene).toHaveAttribute("data-presentation", "still");
  await expect(scene.locator(".compact-stage")).toHaveCount(0);
});

test("original catalog imagery has scroll depth while its purchase controls stay aligned", async ({
  page,
  isMobile,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/catalog");
  const card = page.locator(".catalog-card").first();
  await card.scrollIntoViewIfNeeded();
  if (isMobile) await expect(card).toHaveCSS("transform-style", "flat");
  const icon = card.locator(".app-icon-artwork");
  await expect(icon).toHaveClass(/motion-image/);
  await expect
    .poll(() => card.evaluate((element) => element.style.transform))
    .toBe("");
  const placement = () =>
    card.evaluate((element) => {
      const root = element.getBoundingClientRect();
      const button = element
        .querySelector(".price-button")!
        .getBoundingClientRect();
      const icon = element.querySelector(".app-icon-artwork")!;
      return {
        x: button.x - root.x,
        y: button.y - root.y,
        image: getComputedStyle(icon).translate,
      };
    });
  const before = await placement();
  await page.evaluate(() => window.scrollBy({ top: 150, behavior: "instant" }));
  await expect
    .poll(async () => (await placement()).image)
    .not.toBe(before.image);
  const after = await placement();
  expect(Math.abs(after.x - before.x)).toBeLessThan(0.5);
  expect(Math.abs(after.y - before.y)).toBeLessThan(0.5);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(icon).not.toHaveClass(/motion-image/);
  expect(
    await icon.evaluate((element) => getComputedStyle(element).translate),
  ).toBe("none");
});

test("functional tabs retain a moving decorative scene and respect system reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const path of [
    "/catalog",
    "/account",
    "/installer",
    "/help",
    "/install/max",
  ]) {
    await page.goto(path);
    const scene = page.locator(".cinema-route-backdrop .cinematic-scene");
    await expect(scene).toHaveAttribute("data-motion-visible", "true");
    const light = scene.locator(".cinematic-scene-light");
    await expect(light).toHaveCSS("animation-play-state", "running");
    const initial = await light.evaluate(
      (element) => getComputedStyle(element).transform,
    );
    await expect
      .poll(() =>
        light.evaluate((element) => getComputedStyle(element).transform),
      )
      .not.toBe(initial);
    await expect(scene).toHaveCSS("pointer-events", "none");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(
    page.locator(".cinema-route-backdrop .cinematic-scene-light"),
  ).toHaveCSS("animation-name", "none");
});

test("the three studio backgrounds follow visibility and motion preferences", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const lights = page.locator(".cinema-lights");
  await expect(lights).toHaveCount(3);
  const intro = lights.first().locator(".cinema-ribbon");
  await expect(intro).toHaveCSS("animation-play-state", "running");
  const orbit = page.locator("#cinema-discover .cinema-orbits");
  await orbit.evaluate((el) =>
    el
      .closest("section")!
      .scrollIntoView({ behavior: "instant", block: "start" }),
  );
  await expect(orbit).toHaveCSS("animation-play-state", "running");
  await expect(orbit).toHaveCSS("pointer-events", "none");
  await page
    .locator('[data-cinema-chapter="install"]')
    .scrollIntoViewIfNeeded();
  await expect(intro).toHaveCSS("animation-play-state", "paused");
  await page
    .getByRole("button", { name: "Остановить анимацию", exact: true })
    .click();
  await expect(orbit).toHaveCSS("animation-play-state", "paused");
  await page
    .getByRole("button", { name: "Включить анимацию", exact: true })
    .click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect
    .poll(() =>
      lights.evaluateAll((nodes) =>
        nodes.reduce(
          (count, n) => count + n.getAnimations({ subtree: true }).length,
          0,
        ),
      ),
    )
    .toBe(0);
});
