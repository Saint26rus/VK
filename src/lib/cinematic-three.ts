import * as THREE from "three";
import { addPhoneDetails } from "./cinematic-phone-detail";
import { machinedShell, studioFinish, oled } from "./cinematic-studio";
import { addStudioLights } from "./cinematic-light-trails";
import { cinematicAppIcons, cinematicDockIcons } from "./cinematic-assets";
import type { CinematicSceneVariant } from "@/components/cinematic-scene";

type SceneEvents = { ready: () => void; fallback: () => void };
// Decode the same nine local originals once for all three chapters.
let art: Promise<HTMLImageElement[]> | undefined;
export function prepareCinematicArt() {
  if (!art) {
    art = Promise.all(
      [...cinematicAppIcons, cinematicDockIcons[0]].map(async (source) => {
        const img = new Image();
        img.src = source;
        await img.decode();
        return img;
      }),
    ).catch((error) => {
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

function drawScreen(c: CanvasRenderingContext2D, artwork: HTMLImageElement[]) {
  c.setTransform(1.5, 0, 0, 1.5, 0, 0);
  c.fillStyle = "#fff";
  c.font = "600 23px Arial,sans-serif";
  c.fillText("9:41", 42, 50);
  c.fillStyle = "#06040b";
  roundedPath(c, 188, 18, 136, 39, 22);
  c.fill();
  c.fillStyle = "#211e33";
  c.beginPath();
  c.arc(300, 37, 8, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#7779b0";
  c.beginPath();
  c.arc(302, 34, 2, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#fff";
  [5, 9, 13, 17].forEach((value, i) =>
    c.fillRect(361 + i * 7, 48 - value, 4.7, value),
  );
  c.strokeStyle = "#fff";
  c.lineWidth = 3.5;
  for (const r of [3, 9, 15]) {
    c.beginPath();
    c.arc(412, 48, r, -2.36, -0.79);
    c.stroke();
  }
  c.lineWidth = 1.5;
  roundedPath(c, 437, 32, 31, 16, 5);
  c.stroke();
  roundedPath(c, 439.5, 34.5, 25, 11, 3);
  c.fill();
  c.fillRect(470, 37, 2, 6);
  for (let i = 0; i < 8; i++) {
    drawIcon(
      c,
      artwork[i],
      30 + (i % 4) * 119,
      322 + Math.floor(i / 4) * 125,
      95,
    );
  }
  c.fillStyle = "#97869c70";
  roundedPath(c, 16, 830, 480, 134, 48);
  c.fill();
  c.strokeStyle = "#ffffff39";
  c.stroke();
  [8, 4, 1, 0].forEach((id, slot) =>
    drawIcon(c, artwork[id], 36 + slot * 115, 850, 94),
  );
  c.fillStyle = "#ffffffed";
  roundedPath(c, 170, 998, 172, 6, 4);
  c.fill();
  c.beginPath();
  c.arc(246, 777, 5, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#ffffff66";
  c.beginPath();
  c.arc(266, 777, 5, 0, Math.PI * 2);
  c.fill();
}

/** A transparent renderer owns only decorative geometry and never receives UI input. */
export function mountCinematicScene(
  host: HTMLDivElement,
  variant: CinematicSceneVariant,
  artwork: HTMLImageElement[],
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
    const animateLights = addStudioLights(scene, stage, variant, clock);
    let disposed = false,
      lost = false,
      frame = 0,
      previousTime = 0;
    let visible = true,
      width = 1,
      height = 1,
      progress = 0;
    let pointerX = 0,
      pointerY = 0,
      smoothX = 0,
      smoothY = 0,
      smoothProgress = 0,
      animationTime = 0,
      previousComposition = 0;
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

    const burgundy = studioFinish(clock, "metal");
    const glass = studioFinish(clock, "glass");

    function phone(back = false) {
      const device = new THREE.Group();
      const body = new THREE.Mesh(
        machinedShell(2.26, 4.69, 0.26, 0.418, 0.058),
        burgundy,
      );
      device.add(body);
      if (back) {
        const backPanel = new THREE.Mesh(
          surface(2.143, 4.573, 0.361),
          studioFinish(clock, "satin"),
        );
        backPanel.position.z = -0.132;
        backPanel.rotation.y = Math.PI;
        device.add(backPanel);
      } else {
        const rim = new THREE.Mesh(surface(2.151, 4.58, 0.363), glass);
        rim.position.z = 0.133;
        device.add(rim);
        const screen = canvasTexture(768, 1536);
        textures.add(screen.texture);
        drawScreen(screen.context, artwork);
        const display = new THREE.Mesh(
          surface(2.055, 4.49, 0.326),
          oled(clock, screen.texture),
        );
        display.position.z = 0.138;
        device.add(display);
      }
      addPhoneDetails(device, back, clock);
      phoneObjects.push(device);
      return device;
    }

    function iconCard(index: number, size: number) {
      const group = new THREE.Group();
      const colors = [
        0x5548ce, 0x125ae3, 0x98b4cd, 0xb6b9d1, 0x26263f, 0x114dd5, 0xc835c5,
        0xb81b55,
      ];
      const color = new THREE.Color(colors[index]).convertLinearToSRGB();
      const tint = new THREE.Vector3(color.r, color.g, color.b);
      const body = new THREE.Mesh(
        machinedShell(size, size, 0.165, size * 0.251, 0.055),
        studioFinish(clock, "tile", tint),
      );
      group.add(body);
      const face = new THREE.Mesh(
        surface(size - 0.071, size - 0.071, size * 0.21),
        new THREE.MeshBasicMaterial({
          map: new THREE.Texture(artwork[index]),
          toneMapped: false,
        }),
      );
      const texture = face.material.map!;
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.needsUpdate = true;
      textures.add(texture);
      face.position.z = 0.084;
      group.add(face);
      return group;
    }

    function createFile() {
      const group = new THREE.Group();
      const card = new THREE.Mesh(
        machinedShell(1.92, 2.565, 0.17, 0.285, 0.054),
        studioFinish(clock, "tile", new THREE.Vector3(0.44, 0.48, 0.69)),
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
        oled(clock, face.texture, true),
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
      center.scale.setScalar(0.705);
      center.rotation.z = -0.05;
      stage.add(center);
      const orbitIcons = [0, 1, 2, 6, 4, 5, 3];
      for (const [index, id] of orbitIcons.entries()) {
        const group = iconCard(id, index % 3 === 0 ? 0.89 : 0.79);
        const angle = ((index + 0.1) * Math.PI * 2) / orbitIcons.length;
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
      device.scale.setScalar(0.83);
      device.rotation.y = 0.14;
      device.rotation.z = 0.09;
      stage.add(device);
      fileObject = createFile();
      fileObject.position.set(-1.04, -0.12, 0.53);
      stage.add(fileObject);
      const check = new THREE.Group();
      check.add(
        new THREE.Mesh(
          machinedShell(0.72, 0.72, 0.155, 0.19, 0.05),
          studioFinish(clock, "tile", new THREE.Vector3(0.38, 0.31, 0.86)),
        ),
      );
      const checkFace = canvasTexture(128, 128);
      textures.add(checkFace.texture);
      const checkContext = checkFace.context;
      const violet = checkContext.createLinearGradient(0, 0, 100, 128);
      violet.addColorStop(0, "#b3b3ff");
      violet.addColorStop(1, "#5755e5");
      checkContext.fillStyle = violet;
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
        new THREE.MeshBasicMaterial({
          map: checkFace.texture,
          toneMapped: false,
        }),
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
            color: 0xb0a5ed,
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
      if (paused()) {
        progress = 0;
        return;
      }
      if (host.closest(".cinema-route-backdrop")) {
        progress = Math.min(
          1,
          window.scrollY /
            Math.max(
              1,
              document.documentElement.scrollHeight - window.innerHeight,
            ),
        );
      } else {
        const chapter =
          host.closest<HTMLElement>("[data-cinema-chapter]") ?? host;
        const bounds = chapter.getBoundingClientRect();
        progress = THREE.MathUtils.clamp(
          (window.innerHeight * 0.45 - bounds.top) /
            (bounds.height + window.innerHeight * 0.25),
          -1,
          1,
        );
      }
    }

    function compose(time: number, still: boolean) {
      if (!still || !announced) {
        // Advance only while visible/active. Returning to the page never jumps
        // to an unrelated wall-clock phase; pause also keeps the current pose.
        const delta = previousComposition
          ? Math.min((time - previousComposition) / 1000, 0.065)
          : 1 / 60;
        previousComposition = time;
        if (!still) animationTime += delta;
        const t = animationTime;

        const ease = 1 - Math.exp(-delta * 5.5);
        smoothX += ((still ? 0 : pointerX) - smoothX) * ease;
        smoothY += ((still ? 0 : pointerY) - smoothY) * ease;
        smoothProgress += ((still ? 0 : progress) - smoothProgress) * ease;
        const p = still ? 0 : smoothProgress;
        // Orbit the two bodies around a common focus, with separate pivots.
        // Tight yaw limits keep the glossy front glass clear of the rear lenses.
        const { sin, cos } = Math;
        const yaw = sin(t * 0.72);
        const turn = variant === "phone" ? p - 0.24 : p;
        clock.value = t + turn * 1.6;
        animateLights(clock.value, turn);
        stage.rotation.set(
          0.105 * smoothY + 0.09 * turn + 0.037 * sin(t * 0.71),
          turn * 0.46 + smoothX * 0.26 + 0.105 * yaw,
          -0.076 * turn + 0.026 * sin(t * 0.79),
        );
        stage.position.set(
          0.085 * smoothX,
          0.025 + 0.075 * sin(t * 1.15) + 0.09 * turn,
          0.105 * sin(t * 0.77),
        );
        camera.position.x = 0.38 * sin(t * 0.59) + 0.38 * smoothX;
        camera.position.y = 0.095 * cos(t * 0.85) + 0.23 * smoothY;
        camera.lookAt(0, 0, 0);
        if (phoneObjects.length > 1) {
          const [back, front] = phoneObjects;
          const spread = 0.125 * sin(t * 0.93 + 0.25) + turn * 0.14;
          back.rotation.set(
            0.014 + 0.092 * sin(t * 0.81 + 0.84),
            Math.PI + 0.23 + 0.21 * sin(t * 0.75 + 1.64) - turn * 0.37,
            -0.096 + 0.091 * sin(t * 0.82),
          );
          front.rotation.set(
            -0.048 + 0.092 * sin(t * 0.88 + 0.35),
            -0.184 + 0.225 * sin(t * 0.73 - 0.21) + turn * 0.28,
            -0.109 + 0.085 * sin(t * 0.79 + 0.4),
          );
          back.position.set(
            -0.86 - spread,
            0.074 + 0.16 * cos(t * 1.03 + 0.81),
            -0.61 + 0.115 * sin(t * 0.81),
          );
          front.position.set(
            0.79 + spread,
            -0.04 + 0.132 * sin(t * 1.1 - 0.43),
            0.48 + 0.134 * cos(t * 0.87),
          );
        } else {
          const device = phoneObjects[0];
          const install = variant === "installer";
          device.rotation.set(
            -0.057 + 0.105 * sin(t * 0.88),
            (install ? 0.21 : -0.16) +
              turn * 0.22 +
              0.235 * sin(t * 0.86 + 0.32),
            (install ? 0.104 : -0.065) + 0.076 * sin(t * 0.96),
          );
          device.position.y = 0.012 + 0.133 * sin(t * 1.02 + 0.83);
          device.position.z = (install ? -0.24 : 0.015) + 0.16 * sin(t * 0.79);
        }
        for (const { group, angle, phase } of orbitObjects) {
          // A tilted, slightly eccentric orbit. The far side passes behind
          // the phone while the nearer icons catch the strip lights.
          const a = angle + t * 0.31 + turn * 1.17;
          const z = 1.38 * sin(a + 0.37) + 0.19 * sin(t * 0.92 + phase);
          group.position.set(
            cos(a) * (2.29 + 0.083 * sin(t + phase)),
            sin(a) * (1.76 + 0.26 * cos(t * 0.57)) +
              0.115 * sin(t * 1.12 + phase),
            z,
          );
          group.rotation.set(
            -0.11 + 0.19 * sin(t * 0.91 + phase),
            cos(a) * 0.47 - 0.23 * turn + 0.19 * sin(t * 0.88 + phase),
            sin(a) * 0.19 + 0.106 * sin(t * 1.02 + phase),
          );
        }
        if (fileObject && checkObject) {
          const phase = (t * 0.255) % 1;
          const pulse = Math.exp(-Math.pow((phase - 0.72) / 0.083, 2));
          fileObject.rotation.set(
            0.07 + 0.106 * sin(t * 0.88 + 0.5),
            -0.29 + 0.27 * sin(t * 0.92 + 0.41) + turn * 0.31,
            -0.174 + 0.107 * sin(t * 1.07),
          );
          fileObject.position.set(
            -1.09 + 0.128 * sin(t * 0.8),
            -0.147 + 0.205 * sin(t * 1.31),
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
          checkObject.scale.setScalar(1 + 0.22 * pulse);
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

    function renderStatic() {
      if (disposed || lost || width < 2 || height < 2) return;
      compose(performance.now(), paused());
    }

    function tick(time: number) {
      frame = 0;
      if (disposed || lost || !visible || document.hidden || paused()) return;
      const interval = mobileQuery.matches ? 1000 / 30 : 1000 / 60;
      if (time - previousTime >= interval - 0.8) {
        previousTime = time;
        compose(time, false);
      }
      frame = requestAnimationFrame(tick);
    }

    function activity() {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      previousComposition = 0;
      sceneProgress();
      if (!visible || document.hidden) {
        pointerX = pointerY = 0;
        return;
      }
      if (paused()) {
        // Keep the eased pose when pausing. On resume the pointer influence
        // decays from that pose rather than snapping to an immediate zero.
        pointerX = pointerY = 0;
        renderStatic();
      } else if (!disposed && !lost && visible && !document.hidden) {
        previousTime = 0;
        frame = requestAnimationFrame(tick);
      }
    }

    function resize() {
      const rect = host.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      if (width < 2 || height < 2) return;
      renderer.setPixelRatio(
        Math.min(
          window.devicePixelRatio || 1,
          mobileQuery.matches ? 1.5 : 1.75,
        ),
      );
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      // Allow for the moving top corners and the depth of the orbit.
      const narrow = mobileQuery.matches;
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
      sceneProgress();
      renderStatic();
    }

    function pointer(event: PointerEvent) {
      if (
        paused() ||
        (!pointerQuery.matches && event.pointerType !== "touch") ||
        !visible
      )
        return;
      const rect = host.getBoundingClientRect();
      if (event.pointerType === "touch") {
        // Observe native swipes without owning a gesture or preventing scroll.
        if (
          event.clientY < rect.top ||
          event.clientY > rect.bottom ||
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          host.closest(".cinema-route-backdrop")
        )
          return;
      }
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
    const releaseTouch = (event: PointerEvent) => {
      if (event.pointerType === "touch") leave();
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
        visible = entries[0]?.isIntersecting ?? false;
        activity();
      },
      { threshold: 0 },
    );
    observer.observe(host);
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    window.addEventListener("scroll", sceneProgress, { passive: true });
    window.addEventListener("pointermove", pointer, { passive: true });
    window.addEventListener("pointerleave", leave);
    window.addEventListener("pointerdown", pointer, { passive: true });
    window.addEventListener("pointerup", releaseTouch, { passive: true });
    window.addEventListener("pointercancel", releaseTouch, { passive: true });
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
      window.removeEventListener("scroll", sceneProgress);
      window.removeEventListener("pointermove", pointer);
      window.removeEventListener("pointerleave", leave);
      window.removeEventListener("pointerdown", pointer);
      window.removeEventListener("pointerup", releaseTouch);
      window.removeEventListener("pointercancel", releaseTouch);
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
    if (!paused()) activity();
    return release;
  } catch {
    emergencyCleanup();
    events.fallback();
    return () => {};
  }
}
