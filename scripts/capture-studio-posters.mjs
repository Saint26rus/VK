import { chromium } from "@playwright/test";
import { writeFile } from "node:fs/promises";

// Capture the production canvas with transparency. Preserve the drawing
// buffer only for this export, never for visitors to the store.
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--disable-dev-shm-usage",
  ],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 1100 },
    deviceScaleFactor: 2,
    reducedMotion: "reduce",
  });
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, options, ...args) {
      return original.call(
        this,
        type,
        type === "webgl2"
          ? { ...options, preserveDrawingBuffer: true }
          : options,
        ...args,
      );
    };
  });
  await page.goto(process.env.BASE_URL || "http://127.0.0.1:3000/", {
    waitUntil: "networkidle",
  });
  await page.addStyleTag({
    // At the desktop renderer's 1.75 DPR limit this gives a 1024px buffer.
    content:
      ".cinematic-home .cinema-chapter-stage .cinematic-scene {width:585.25px!important;height:585.25px!important} ",
  });
  const captures = [];
  for (const [chapter, file] of [
    ["intro", "phone"],
    ["discover", "orbit"],
    ["install", "installer"],
  ]) {
    const section = page.locator(`[data-cinema-chapter="${chapter}"]`);
    await section.evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    const canvas = section.locator(
      '.cinematic-scene[data-scene-state="ready"] canvas',
    );
    await canvas.waitFor({ timeout: 30000 });
    await page.waitForFunction(
      (el) => el.width === 1024 && el.height === 1024,
      await canvas.elementHandle(),
      { timeout: 10000 },
    );
    const data = await canvas.evaluate((el) => {
      const sample = document.createElement("canvas");
      sample.width = sample.height = 64;
      const ctx = sample.getContext("2d");
      ctx.drawImage(el, 0, 0, 64, 64);
      const rgba = ctx.getImageData(0, 0, 64, 64).data;
      const solid = rgba.filter((v, i) => i % 4 === 3 && v > 240).length;
      if (solid < 250 || solid > 3800)
        throw new Error("Missing geometry or opaque background");
      return el.toDataURL("image/webp", 0.94);
    });
    if (!data.startsWith("data:image/webp;base64,"))
      throw new Error("WebP export failed");
    captures.push([
      `public/artwork/cinema/${file}-titanium.webp`,
      Buffer.from(data.split(",")[1], "base64"),
    ]);
  }
  for (const [path, buffer] of captures) {
    await writeFile(path, buffer);
    console.log(path, buffer.length);
  }
} finally {
  await browser.close();
}
