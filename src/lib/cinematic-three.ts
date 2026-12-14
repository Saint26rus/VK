import * as THREE from "three";
import { addPhoneDetails } from "./cinematic-phone-detail";
import {
  machinedShell,
  brushed,
  handsetFinish,
  enamel,
} from "./cinematic-studio";
import { CameraAxis, frameSeconds } from "./cinematic-motion";
import { addStudioFloor } from "./cinematic-floor";
import {
  cinematicAppIcons,
  cinematicDockIcons,
  cinematicPlate,
} from "./cinematic-assets";
import type { CinematicSceneVariant } from "@/components/cinematic-scene";

type SceneEvents = { ready: () => void; fallback: () => void };
type CinematicArt = {
  apps: HTMLImageElement[];
  dock: HTMLImageElement[];
  plate: HTMLImageElement;
};

async function decodeImage(source: string) {
  const img = new Image();
  img.src = source;
  await img.decode();
  return img;
}

// Keep the dock independent of the app grid and share both across chapters.
let art: Promise<CinematicArt> | undefined;
export function prepareCinematicArt() {
  if (!art) {
    art = Promise.all([
      Promise.all(cinematicAppIcons.map(decodeImage)),
      Promise.all(cinematicDockIcons.map(decodeImage)),
      decodeImage(cinematicPlate),
    ])
      .then(([apps, dock, plate]) => ({ apps, dock, plate }))
      .catch((error) => {
        art = undefined;
        throw error;
      });
  }
  return art;
}

function roundedShape(width: number, height: number, radius: number) {
  const shape = new THREE.Shape();
  const x = -width / 2,
    y = -height / 2,
    r = Math.min(radius, width / 2, height / 2);
  shape.moveTo(x + r, y);
  shape.lineTo(x + width - r, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + r);
  shape.lineTo(x + width, y + height - r);
  shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  shape.lineTo(x + r, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

function surface(width: number, height: number, radius: number) {
  const geometry = new THREE.ShapeGeometry(
    roundedShape(width, height, radius),
    12,
  );
  const positions = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let index = 0; index < positions.count; index++) {
    uv.setXY(
      index,
      positions.getX(index) / width + 0.5,
      positions.getY(index) / height + 0.5,
    );
  }
  return geometry;
}

function canvasTexture(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 2;
  return { canvas, context, texture };
}

function roundedPath(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.lineTo(x + width - r, y);
  context.quadraticCurveTo(x + width, y, x + width, y + r);
  context.lineTo(x + width, y + height - r);
  context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  context.lineTo(x + r, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - r);
  context.lineTo(x, y + r);
  context.quadraticCurveTo(x, y, x + r, y);
  context.closePath();
}

function drawIcon(
  context: CanvasRenderingContext2D,
  icon: HTMLImageElement,
  x: number,
  y: number,
  size: number,
) {
  context.save();
  roundedPath(context, x, y, size, size, size * 0.23);
  context.clip();
  context.drawImage(icon, x, y, size, size);
  context.restore();
}

function drawScreen(c: CanvasRenderingContext2D, artwork: CinematicArt) {
  // 512 x 1108 logical coordinates include the black cover-glass border.
  c.setTransform(1.5, 0, 0, 1.5, 0, 0);
  c.fillStyle = "#faf9f7";
  c.font = "600 23px Arial,sans-serif";
  c.fillText("9:41", 62, 62);
  [6, 10, 14, 18].forEach((value, i) =>
    c.fillRect(357 + i * 6, 60 - value, 4.2, value),
  );
  c.strokeStyle = "#faf9f7";
  c.lineWidth = 3.3;
  for (const r of [2.4, 8, 14]) {
    c.beginPath();
    c.arc(401, 59, r, -2.36, -0.79);
    c.stroke();
  }
  c.lineWidth = 1.5;
  roundedPath(c, 423, 44, 31, 16, 5);
  c.stroke();
  roundedPath(c, 425.5, 46.5, 24, 11, 3);
  c.fill();
  c.fillRect(456, 49, 2, 6);
  const labels = [
    "MAX",
    "ВКонтакте",
    "Онлайн",
    "Авито",
    "RUTUBE",
    "Почта",
    "VK Музыка",
    "VK Видео",
  ];
  c.textAlign = "center";
  c.font = "500 17px Arial,sans-serif";
  for (const [i, icon] of artwork.apps.entries()) {
    const x = 48 + (i % 4) * 112,
      y = 302 + Math.floor(i / 4) * 139;
    drawIcon(c, icon, x, y, 80);
    c.save();
    c.shadowColor = "#000b";
    c.shadowBlur = 6;
    c.fillText(labels[i], x + 40, y + 103);
    c.restore();
  }
  c.fillStyle = "rgba(136,126,133,.4)";
  roundedPath(c, 35, 908, 442, 119, 42);
  c.fill();
  c.strokeStyle = "#ffffff22";
  c.stroke();
  artwork.dock.forEach((icon, slot) => {
    drawIcon(c, icon, 57 + slot * 106, 927, 80);
  });
  c.fillStyle = "#ffffffec";
  roundedPath(c, 175, 1066, 162, 6, 3);
  c.fill();
  c.beginPath();
  c.arc(247, 860, 4.3, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#ffffff66";
  c.beginPath();
  c.arc(265, 860, 4.3, 0, Math.PI * 2);
  c.fill();
}

/** A transparent renderer owns only decorative geometry and never receives UI input. */
export function mountCinematicScene(
  host: HTMLDivElement,
  variant: CinematicSceneVariant,
  artwork: CinematicArt,
  events: SceneEvents,
): () => void {
  let emergencyCleanup = () => {};
  try {
    let renderer: THREE.WebGLRenderer;
    const canvas = document.createElement("canvas");
    // Avoid Three's constructor error log when WebGL is intentionally unavailable.
    const context = canvas.getContext("webgl2", {
      alpha: true,
      antialias: true,
      powerPreference: "low-power",
    });
    if (!context) {
      events.fallback();
      return () => {};
    }
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        context,
        alpha: true,
        antialias: true,
        powerPreference: "low-power",
      });
    } catch {
      events.fallback();
      return () => {};
    }

    emergencyCleanup = () => {
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    const clock = { value: 0 };
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
    camera.position.set(0, 0.05, 9.2);
    const stage = new THREE.Group();
    scene.add(stage);
    const textures = new Set<THREE.Texture>();
    let announced = false;
    const updateFloor = addStudioFloor(scene, stage, variant, clock);
    let disposed = false,
      lost = false,
      warmed = false,
      frame = 0;
    let visible = false,
      width = 0,
      height = 0,
      pixelRatio = 0,
      narrowLayout = false;
    const backdrop = !!host.closest(".cinema-route-backdrop");
    const chapter = host.closest<HTMLElement>("[data-cinema-chapter]") ?? host;
    let progress = 0,
      scrollDirty = true;
    const markScroll = () => {
      scrollDirty = true;
    };
    const horizontal = new CameraAxis();
    const vertical = new CameraAxis();
    const depth = new CameraAxis();
    let pointerX = 0,
      pointerY = 0,
      animationTime = 0;
    let previousFrame: number | null = null;
    // Keep quality changes infrequent and one-way for this scene. Resizing
    // the drawing buffer on every slow frame would create another hitch.
    let qualityScale = 1;
    let measuredFrames = 0;
    let slowFrames = 0;
    const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pointerQuery = window.matchMedia(
      "(hover: hover) and (pointer: fine)",
    );
    const mobileQuery = window.matchMedia("(max-width: 760px)");
    const paused = () =>
      reducedQuery.matches || document.body.dataset.motionPaused === "true";
    const phoneObjects: THREE.Group[] = [];
    const orbitObjects: { group: THREE.Group; angle: number; phase: number }[] =
      [];

    const transferPoints: THREE.Mesh[] = [];
    let fileObject: THREE.Group | undefined;
    let checkObject: THREE.Group | undefined;

    const plate = new THREE.Texture(artwork.plate);
    plate.anisotropy = 4;
    plate.needsUpdate = true;
    textures.add(plate);

    function phone(back = false) {
      const device = new THREE.Group();
      device.name = "handset";
      device.scale.x = 0.963;
      const shell = machinedShell(2.26, 4.69, 0.26, 0.427, 0.036);
      if (back) {
        device.add(new THREE.Mesh(shell, handsetFinish(clock, plate, "back")));
      } else {
        const screen = canvasTexture(768, 1662);
        textures.add(screen.texture);
        screen.texture.colorSpace = THREE.NoColorSpace;
        drawScreen(screen.context, artwork);
        device.add(
          new THREE.Mesh(
            shell,
            handsetFinish(clock, plate, "front", screen.texture),
          ),
        );
      }
      addPhoneDetails(device, back, clock, plate);
      phoneObjects.push(device);
      return device;
    }

    function iconCard(index: number, size: number) {
      const group = new THREE.Group();
      group.name = "tile";
      const tint = new THREE.Vector3(0.26, 0.225, 0.245);
      const body = new THREE.Mesh(
        machinedShell(size, size, 0.115, size * 0.25, 0.026),
        brushed(clock, tint),
      );
      group.add(body);
      const texture = new THREE.Texture(artwork.apps[index]);
      texture.anisotropy = 2;
      texture.needsUpdate = true;
      textures.add(texture);
      const face = new THREE.Mesh(
        surface(size - 0.041, size - 0.041, size * 0.22),
        enamel(clock, texture),
      );
      face.position.z = 0.059;
      group.add(face);
      return group;
    }

    function createFile() {
      const group = new THREE.Group();
      const card = new THREE.Mesh(
        machinedShell(1.92, 2.565, 0.17, 0.285, 0.054),
        brushed(clock, new THREE.Vector3(0.38, 0.36, 0.38), 0.25),
      );
      group.add(card);
      const face = canvasTexture(384, 512);
      textures.add(face.texture);
      const c = face.context;
      c.strokeStyle = "#e4e6ff";
      c.lineWidth = 8;
      c.lineCap = "round";
      c.lineJoin = "round";
      c.beginPath();
      c.moveTo(192, 260);
      c.lineTo(192, 137);
      c.moveTo(145, 184);
      c.lineTo(192, 137);
      c.lineTo(239, 184);
      c.stroke();
      c.beginPath();
      c.moveTo(112, 270);
      c.lineTo(112, 301);
      c.quadraticCurveTo(112, 320, 132, 320);
      c.lineTo(252, 320);
      c.quadraticCurveTo(272, 320, 272, 301);
      c.lineTo(272, 270);
      c.stroke();
      c.fillStyle = "#f1efff";
      c.font = "500 53px Arial, sans-serif";
      c.textAlign = "center";
      c.fillText(".ipa", 192, 425);
      face.texture.needsUpdate = true;
      const cover = new THREE.Mesh(
        surface(1.82, 2.46, 0.235),
        enamel(clock, face.texture, true),
      );
      cover.position.z = 0.087;
      group.add(cover);
      group.rotation.set(0.05, -0.27, -0.16);
      return group;
    }

    // Build once. The transforms below move real meshes, never a flattened screenshot.
    if (variant === "phone") {
      const back = phone(true);
      back.position.set(-0.76, 0.12, -0.44);
      stage.add(back);
      const front = phone();
      front.position.set(0.66, -0.05, 0.28);
      stage.add(front);
    } else if (variant === "orbit") {
      const center = phone();
      center.scale.multiplyScalar(0.735);
      center.rotation.z = -0.05;
      stage.add(center);
      const orbitIcons = [0, 1, 2, 6, 4, 5, 3];
      for (const [index, id] of orbitIcons.entries()) {
        const group = iconCard(id, index % 3 === 0 ? 0.825 : 0.754);
        const angle = ((index - 0.25) * Math.PI * 2) / orbitIcons.length;
        group.position.set(
          Math.cos(angle) * 2.15,
          Math.sin(angle) * 2.12,
          Math.sin(angle * 2) * 0.44,
        );
        group.rotation.set(
          -0.07,
          Math.cos(angle) * 0.25,
          Math.sin(angle) * 0.13,
        );
        stage.add(group);
        orbitObjects.push({ group, angle, phase: index * 0.7 });
      }
    } else {
      const device = phone();
      device.position.set(0.94, 0.05, -0.18);
      device.scale.multiplyScalar(0.879);
      device.rotation.y = 0.14;
      device.rotation.z = 0.09;
      stage.add(device);
      fileObject = createFile();
      fileObject.name = "file";
      fileObject.position.set(-1.04, -0.12, 0.53);
      stage.add(fileObject);
      const check = new THREE.Group();
      check.add(
        new THREE.Mesh(
          machinedShell(0.72, 0.72, 0.155, 0.19, 0.05),
          brushed(clock, new THREE.Vector3(0.29, 0.29, 0.31)),
        ),
      );
      const checkFace = canvasTexture(128, 128);
      textures.add(checkFace.texture);
      const checkContext = checkFace.context;
      const graphite = checkContext.createLinearGradient(0, 0, 100, 128);
      graphite.addColorStop(0, "#696976");
      graphite.addColorStop(1, "#23232d");
      checkContext.fillStyle = graphite;
      checkContext.fillRect(0, 0, 128, 128);
      checkContext.strokeStyle = "#ffffff";
      checkContext.lineWidth = 9;
      checkContext.lineCap = "round";
      checkContext.lineJoin = "round";
      checkContext.beginPath();
      checkContext.moveTo(32, 63);
      checkContext.lineTo(55, 85);
      checkContext.lineTo(96, 42);
      checkContext.stroke();
      checkFace.texture.needsUpdate = true;
      const checkSurface = new THREE.Mesh(
        surface(0.65, 0.65, 0.16),
        enamel(clock, checkFace.texture),
      );
      checkSurface.position.z = 0.079;
      check.add(checkSurface);
      check.position.set(0.73, -0.48, 0.6);
      checkObject = check;
      stage.add(check);
      Array.from({ length: 12 }, (_, i) => i).forEach((index) => {
        const point = new THREE.Mesh(
          new THREE.SphereGeometry(0.012 + index * 0.002, 10, 8),
          new THREE.MeshBasicMaterial({
            color: 0xf3ddd6,
            transparent: true,
            opacity: 0.6,
          }),
        );
        point.position.z = 0.93;
        transferPoints.push(point);
        stage.add(point);
      });
    }

    function sceneProgress() {
      if (!scrollDirty) return;
      scrollDirty = false;
      if (backdrop) {
        progress = Math.min(
          1,
          window.scrollY /
            Math.max(
              1,
              document.documentElement.scrollHeight - window.innerHeight,
            ),
        );
      } else {
        const bounds = chapter.getBoundingClientRect();
        progress = THREE.MathUtils.clamp(
          (window.innerHeight * 0.45 - bounds.top) /
            (bounds.height + window.innerHeight * 0.25),
          -1,
          1,
        );
      }
    }

    function compose(delta: number) {
      // Resize and pause can redraw the current pose without changing the clock.
      if (delta > 0 || !announced) {
        animationTime += delta;
        const t = animationTime;
        const smoothX = horizontal.follow(pointerX, delta, 13);
        const smoothY = vertical.follow(pointerY, delta, 13);
        const p = depth.follow(progress, delta, 10);
        // Orbit the two bodies around a common focus, with separate pivots.
        // Tight yaw limits keep the glossy front glass clear of the rear lenses.
        const { sin, cos } = Math;
        const turn = variant === "phone" ? p - 0.24 : p;
        clock.value = t + turn * 1.6;
        // A dolly arc around the products gives real depth while keeping
        // the glass faces readable. Both pivots follow the same camera beat.
        const pan = sin(t * 0.57);
        stage.rotation.set(
          0.075 * smoothY + 0.055 * turn + 0.021 * sin(t * 0.71),
          turn * 0.395 + smoothX * 0.215 + 0.128 * pan,
          -0.038 * turn + 0.012 * sin(t * 0.61),
        );
        stage.position.set(
          0.058 * smoothX,
          0.026 + 0.026 * sin(t * 0.83) + 0.051 * turn,
          0.125 * sin(t * 0.61),
        );
        camera.position.x = -0.44 * sin(t * 0.51) + 0.33 * smoothX;
        camera.position.y = 0.23 + 0.127 * cos(t * 0.62) + 0.15 * smoothY;
        camera.lookAt(0, 0, 0);
        if (phoneObjects.length > 1) {
          const [back, front] = phoneObjects;
          const spread = 0.083 * sin(t * 0.77 + 0.2) + turn * 0.073;
          back.rotation.set(
            0.053 + 0.044 * sin(t * 0.57 + 0.84),
            0.345 + 0.135 * cos(t * 0.62) - turn * 0.225,
            0.026 + 0.051 * sin(t * 0.56),
          );
          front.rotation.set(
            -0.026 + 0.058 * sin(t * 0.61),
            -0.216 + 0.155 * sin(t * 0.61 - 0.28) + turn * 0.22,
            -0.079 + 0.047 * sin(t * 0.64 - 0.44),
          );
          back.position.set(
            -0.892 - spread,
            -0.02 + 0.037 * cos(t * 0.87 + 0.34),
            -0.503 + 0.065 * sin(t * 0.57),
          );
          front.position.set(
            0.787 + spread,
            0.007 + 0.059 * sin(t * 0.84 - 0.23),
            0.423 + 0.072 * cos(t * 0.74),
          );
        } else {
          const device = phoneObjects[0];
          const install = variant === "installer";
          device.rotation.set(
            0.005 + 0.062 * sin(t * 0.71),
            (install ? 0.232 : -0.224) +
              turn * 0.14 +
              0.164 * sin(t * 0.67 + 0.22),
            (install ? 0.067 : -0.049) + 0.052 * sin(t * 0.67),
          );
          device.position.y = 0.022 + 0.071 * sin(t * 0.83 + 0.83);
          device.position.z = (install ? -0.24 : 0.015) + 0.11 * sin(t * 0.76);
        }
        for (const { group, angle, phase } of orbitObjects) {
          // A tilted, slightly eccentric orbit. The far side passes behind
          // the phone while the nearer icons catch the strip lights.
          const a = angle + t * 0.252 + turn * 1.12;
          const z = 1.38 * sin(a + 0.37) + 0.19 * sin(t * 0.92 + phase);
          group.position.set(
            cos(a) * (2.29 + 0.083 * sin(t + phase)),
            sin(a) * (1.87 + 0.26 * cos(t * 0.57)) +
              0.115 * sin(t * 1.12 + phase),
            z,
          );
          group.rotation.set(
            -0.11 + 0.118 * sin(t * 0.75 + phase),
            cos(a) * 0.47 - 0.23 * turn + 0.19 * sin(t * 0.88 + phase),
            sin(a) * 0.114 + 0.071 * sin(t * 1.02 + phase),
          );
        }
        if (fileObject && checkObject) {
          const phase = (t * 0.255) % 1;
          const pulse = Math.exp(-Math.pow((phase - 0.72) / 0.083, 2));
          fileObject.rotation.set(
            0.07 + 0.106 * sin(t * 0.88 + 0.5),
            -0.29 + 0.27 * sin(t * 0.92 + 0.41) + turn * 0.31,
            -0.174 + 0.066 * sin(t * 0.81),
          );
          fileObject.position.set(
            -1.09 + 0.128 * sin(t * 0.8),
            -0.147 + 0.12 * sin(t * 1.08),
            0.52 + 0.096 * cos(t * 1.23),
          );
          checkObject.position.set(
            0.84 + 0.08 * cos(t * 1.01),
            -0.54 + 0.09 * sin(t * 1.07 + 0.8),
            0.6 + 0.24 * pulse,
          );
          checkObject.rotation.set(
            0.07 * sin(t * 0.76),
            0.19 * sin(t * 1.17 + 0.73),
            0.122 * sin(t * 1.44),
          );
          checkObject.scale.setScalar(0.855 + 0.14 * pulse);
          transferPoints.forEach((point, i) => {
            const a = THREE.MathUtils.clamp((phase - 0.018 * i) / 0.52, 0, 1);
            point.position.lerpVectors(
              fileObject!.position,
              checkObject!.position,
              a,
            );
            point.position.z += 0.28 + 0.18 * sin(a * Math.PI);
            point.position.y += 0.46 * sin(a * Math.PI);
            point.scale.setScalar(0.54 + sin(a * Math.PI) * 0.82);
            (point.material as THREE.MeshBasicMaterial).opacity =
              sin(a * Math.PI) * 0.94;
          });
        }
        updateFloor();
      }
      try {
        renderer.render(scene, camera);
        if (!announced) {
          announced = true;
          events.ready();
        }
      } catch {
        lost = true;
        events.fallback();
      }
    }

    function tick(time: number) {
      frame = 0;
      if (disposed || lost || !visible || document.hidden || paused()) return;
      sceneProgress();
      const elapsed = frameSeconds(previousFrame, time);
      if (
        mobileQuery.matches &&
        previousFrame !== null &&
        qualityScale > 0.65
      ) {
        const interval = time - previousFrame;
        // Ignore a resumed tab or a debugger pause, not ordinary slow frames.
        if (interval > 0 && interval < 250) {
          measuredFrames++;
          if (interval > 25) slowFrames++;
          if (measuredFrames >= 40) {
            if (slowFrames >= 18) {
              const nextScale = Math.max(0.65, qualityScale * 0.8);
              pixelRatio *= nextScale / qualityScale;
              qualityScale = nextScale;
              renderer.setDrawingBufferSize(width, height, pixelRatio);
            }
            measuredFrames = slowFrames = 0;
          }
        }
      }
      previousFrame = time;
      compose(elapsed);
      if (!lost) frame = requestAnimationFrame(tick);
    }

    function activity() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      previousFrame = null;
      measuredFrames = slowFrames = 0;
      scrollDirty = true;
      if (!visible || document.hidden || paused()) pointerX = pointerY = 0;
      if (
        !warmed ||
        disposed ||
        lost ||
        !visible ||
        document.hidden ||
        width < 2 ||
        height < 2
      )
        return;
      if (paused()) {
        compose(0);
        return;
      }
      frame = requestAnimationFrame(tick);
    }

    function resize() {
      const rect = host.getBoundingClientRect();
      const narrow = mobileQuery.matches;
      // Bound the fragment workload on large and high-DPI screens. Preserve
      // the full-resolution screen texture and prioritize the main product.
      const area = rect.width * rect.height;
      const budget = backdrop
        ? narrow
          ? 400_000
          : 600_000
        : narrow
          ? 800_000
          : 1_300_000;
      const ratio =
        Math.min(
          window.devicePixelRatio || 1,
          narrow ? 1.65 : 1.75,
          Math.sqrt(budget / Math.max(1, area)),
        ) * (narrow ? qualityScale : 1);
      if (
        width === rect.width &&
        height === rect.height &&
        ratio === pixelRatio &&
        narrowLayout === narrow
      )
        return;
      width = rect.width;
      height = rect.height;
      pixelRatio = ratio;
      narrowLayout = narrow;
      if (width < 2 || height < 2) {
        activity();
        return;
      }
      renderer.setDrawingBufferSize(width, height, ratio);
      camera.aspect = width / height;
      // Allow for the moving top corners and the depth of the orbit.
      const span =
        variant === "phone"
          ? narrow
            ? 8.9
            : 10.85
          : variant === "orbit"
            ? narrow
              ? 11.66
              : 12.98
            : narrow
              ? 9.6
              : 11.45;
      camera.position.z = Math.max(
        variant === "orbit" ? 11.64 : variant === "phone" ? 10.78 : 9.84,
        span / camera.aspect,
      );
      camera.updateProjectionMatrix();
      scrollDirty = true;
      if (warmed && visible && !document.hidden && !lost && !disposed) {
        // A running animation will render the resized buffer on its next
        // frame. Do not spend a second draw during Safari's toolbar resize.
        if (!frame) activity();
      }
    }

    function pointer(event: PointerEvent) {
      if (
        paused() ||
        !pointerQuery.matches ||
        event.pointerType === "touch" ||
        !visible
      )
        return;
      const rect = host.getBoundingClientRect();
      // On touchscreens native scroll is the only camera input. Combining
      // finger tilt with scroll depth caused competing motion during swipes.
      pointerX = THREE.MathUtils.clamp(
        ((event.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2,
        -1,
        1,
      );
      pointerY = THREE.MathUtils.clamp(
        ((event.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2,
        -1,
        1,
      );
    }
    const leave = () => {
      pointerX = pointerY = 0;
    };
    const contextLost = (event: Event) => {
      event.preventDefault();
      lost = true;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      events.fallback();
    };
    canvas.addEventListener("webglcontextlost", contextLost);
    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries[entries.length - 1]?.isIntersecting ?? false;
        activity();
      },
      { threshold: 0 },
    );
    observer.observe(host);
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    window.addEventListener("scroll", markScroll, { passive: true });
    window.addEventListener("pointermove", pointer, { passive: true });
    window.addEventListener("pointerleave", leave);
    window.addEventListener("pointerdown", pointer, { passive: true });
    window.addEventListener("blur", leave, { passive: true });
    window.addEventListener("tapli:motion-change", activity);
    document.addEventListener("visibilitychange", activity);
    reducedQuery.addEventListener("change", activity);
    mobileQuery.addEventListener("change", resize);
    const release = () => {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);

      observer.disconnect();
      resizeObserver.disconnect();
      canvas.removeEventListener("webglcontextlost", contextLost);
      window.removeEventListener("scroll", markScroll);
      window.removeEventListener("pointermove", pointer);
      window.removeEventListener("pointerleave", leave);
      window.removeEventListener("pointerdown", pointer);
      window.removeEventListener("blur", leave);
      window.removeEventListener("tapli:motion-change", activity);
      document.removeEventListener("visibilitychange", activity);
      reducedQuery.removeEventListener("change", activity);
      mobileQuery.removeEventListener("change", resize);
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
          geometries.add(object.geometry);
          for (const material of Array.isArray(object.material)
            ? object.material
            : [object.material])
            materials.add(material);
        }
      });
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
      textures.forEach((texture) => texture.dispose());

      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
    emergencyCleanup = release;
    resize();
    // Compile while the chapter approaches the viewport. Keep the existing
    // poster until the first presented frame, including on slow mobile GPUs.
    void renderer
      .compileAsync(scene, camera)
      .then(() => {
        if (disposed || lost) return;
        warmed = true;
        activity();
      })
      .catch(() => {
        if (disposed || lost) return;
        lost = true;
        events.fallback();
      });
    return release;
  } catch {
    emergencyCleanup();
    events.fallback();
    return () => {};
  }
}
