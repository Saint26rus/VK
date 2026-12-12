import * as THREE from "three";
import { addPhoneDetails } from "./cinematic-phone-detail";
import { cinematicAppIcons } from "./cinematic-assets";
import type { CinematicSceneVariant } from "@/components/cinematic-scene";

type SceneEvents = { ready: () => void; fallback: () => void };
const images = new Map<string, Promise<HTMLImageElement | null>>();
const labels = [
  "MAX",
  "ВКонтакте",
  "Финансы",
  "Instagram",
  "TikTok",
  "Roblox",
  "Claude",
  "Firefox",
];

function image(source: string) {
  if (!images.has(source)) {
    images.set(
      source,
      new Promise((resolve) => {
        const picture = new Image();
        picture.onload = () => resolve(picture);
        picture.onerror = () => resolve(null);
        picture.src = source;
      }),
    );
  }
  return images.get(source)!;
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

function solid(
  width: number,
  height: number,
  depth: number,
  radius: number,
  edgeWidth = 0.035,
) {
  const geometry = new THREE.ExtrudeGeometry(
    roundedShape(width, height, radius),
    {
      depth,
      steps: 1,
      bevelEnabled: true,
      bevelSize: edgeWidth,
      bevelThickness: 0.035,
      bevelSegments: 3,
      curveSegments: 10,
    },
  );
  geometry.translate(0, 0, -depth / 2);
  return geometry;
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
  icon: HTMLImageElement | null,
  x: number,
  y: number,
  size: number,
  index: number,
) {
  context.save();
  context.beginPath();
  roundedPath(context, x, y, size, size, size * 0.23);
  context.clip();
  context.fillStyle = [
    "#7362ef",
    "#2687fa",
    "#fff",
    "#fc487a",
    "#101018",
    "#3b85e9",
    "#df8b64",
    "#5230af",
  ][index % 8];
  context.fillRect(x, y, size, size);
  if (icon) context.drawImage(icon, x, y, size, size);
  context.restore();
}

/** A transparent renderer owns only decorative geometry and never receives UI input. */
export function mountCinematicScene(
  host: HTMLDivElement,
  variant: CinematicSceneVariant,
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
    let studioTarget: THREE.WebGLRenderTarget | undefined;
    emergencyCleanup = () => {
      studioTarget?.dispose();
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
    // Bake a local studio once: broad softboxes create real reflections on metal and glass.
    const studio = new THREE.Scene();
    studio.background = new THREE.Color(0x07080b);
    const lightboxes: THREE.Mesh[] = [];
    function softbox(
      width: number,
      height: number,
      x: number,
      y: number,
      z: number,
      rx: number,
      ry: number,
      intensity: number,
    ) {
      const panel = new THREE.Mesh(
        new THREE.PlaneGeometry(width, height),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(intensity, intensity * 0.97, intensity * 0.95),
          side: THREE.DoubleSide,
          toneMapped: false,
        }),
      );
      panel.position.set(x, y, z);
      panel.rotation.set(rx, ry, 0);
      studio.add(panel);
      lightboxes.push(panel);
    }
    softbox(4.2, 5.5, -4.4, 3.4, 3.8, -0.15, -0.6, 4.0);
    softbox(0.7, 5.5, 4.8, 0.2, 3.3, 0, 0.9, 3.4);
    softbox(5.5, 3, 0, 3.5, -4.5, 0, Math.PI, 3.0);
    softbox(3, 3.5, 0, 5, 0, Math.PI / 2, 0, 2.8);
    softbox(0.45, 1.4, 3.1, -0.7, 6, 0, 0.35, 2.6);
    const pmrem = new THREE.PMREMGenerator(renderer);
    try {
      studioTarget = pmrem.fromScene(studio, 0.025);
      scene.environment = studioTarget.texture;
      scene.environmentIntensity = 0.82;
    } finally {
      for (const panel of lightboxes) {
        panel.geometry.dispose();
        (panel.material as THREE.Material).dispose();
      }
      pmrem.dispose();
    }
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
    camera.position.set(0, 0.05, 9.2);
    const stage = new THREE.Group();
    scene.add(stage);
    const hemisphere = new THREE.HemisphereLight(0xe4e7ef, 0x151219, 0.32);
    scene.add(hemisphere);
    const key = new THREE.DirectionalLight(0xfff0e5, 2.1);
    key.position.set(-4, 5, 6);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    key.castShadow = true;
    key.shadow.mapSize.setScalar(
      window.matchMedia("(max-width: 760px)").matches ? 512 : 1024,
    );
    key.shadow.camera.left = -4;
    key.shadow.camera.right = 4;
    key.shadow.camera.top = 4;
    key.shadow.camera.bottom = -4;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 18;
    key.shadow.normalBias = 0.025;
    key.shadow.bias = -0.00015;
    key.shadow.radius = 2;
    scene.add(key);
    const edge = new THREE.DirectionalLight(0xd5e0f5, 1.35);
    edge.position.set(4, 2, -3);
    scene.add(edge);
    const frontLight = new THREE.DirectionalLight(0xffffff, 0.45);
    frontLight.position.set(1, -3, 5);
    scene.add(frontLight);
    const textures = new Set<THREE.Texture>();
    const finish = canvasTexture(128, 128);
    const finishPixels = finish.context.createImageData(128, 128);
    for (let index = 0; index < 128 * 128; index++) {
      const value = 220 + (((index * 1103515245 + 12345) >>> 16) % 24);
      finishPixels.data.set([value, value, value, 255], index * 4);
    }
    finish.context.putImageData(finishPixels, 0, 0);
    finish.texture.colorSpace = THREE.NoColorSpace;
    finish.texture.wrapS = finish.texture.wrapT = THREE.RepeatWrapping;
    finish.texture.repeat.set(5, 10);
    finish.texture.needsUpdate = true;
    textures.add(finish.texture);
    let invalidation = 0,
      announced = false;
    function invalidate() {
      if (invalidation || disposed || lost) return;
      invalidation = requestAnimationFrame(() => {
        invalidation = 0;
        renderStatic();
      });
    }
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
    const orbitRings: THREE.Mesh[] = [];
    const transferPoints: THREE.Mesh[] = [];
    let fileObject: THREE.Group | undefined;
    let checkObject: THREE.Group | undefined;

    const burgundy = new THREE.MeshPhysicalMaterial({
      color: 0x3e2230,
      metalness: 0.82,
      roughness: 0.31,
      roughnessMap: finish.texture,
      clearcoat: 0.2,
      clearcoatRoughness: 0.3,
      envMapIntensity: 0.85,
    });
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0x080a10,
      metalness: 0.02,
      roughness: 0.16,
      clearcoat: 0.65,
      clearcoatRoughness: 0.12,
      ior: 1.5,
      envMapIntensity: 0.5,
    });

    function phone(back = false) {
      const device = new THREE.Group();
      const body = new THREE.Mesh(
        solid(2.22, 4.65, 0.19, 0.37, 0.02),
        burgundy,
      );
      device.add(body);
      const backPanel = new THREE.Mesh(
        surface(2.13, 4.56, 0.34),
        new THREE.MeshPhysicalMaterial({
          color: 0x452633,
          metalness: 0.06,
          roughness: 0.44,
          roughnessMap: finish.texture,
          clearcoat: 0.32,
          clearcoatRoughness: 0.34,
          envMapIntensity: 0.85,
        }),
      );
      backPanel.position.z = -0.132;
      backPanel.rotation.y = Math.PI;
      device.add(backPanel);
      const rim = new THREE.Mesh(surface(2.13, 4.56, 0.34), glass);
      rim.position.z = 0.135;
      device.add(rim);

      const screen = canvasTexture(768, 1536);
      textures.add(screen.texture);
      const loaded: (HTMLImageElement | null)[] = new Array(8).fill(null);
      function paintScreen() {
        if (disposed) return;
        const c = screen.context;
        c.setTransform(1.5, 0, 0, 1.5, 0, 0);
        const background = c.createLinearGradient(0, 0, 512, 1024);
        background.addColorStop(0, "#1c1126");
        background.addColorStop(0.55, "#482038");
        background.addColorStop(1, "#140f21");
        c.fillStyle = background;
        c.fillRect(0, 0, 512, 1024);
        const glow = c.createRadialGradient(420, 230, 15, 250, 400, 650);
        glow.addColorStop(0, "#b16d8755");
        glow.addColorStop(0.45, "#6e375145");
        glow.addColorStop(1, "#251a3500");
        c.fillStyle = glow;
        c.fillRect(0, 0, 512, 1024);
        c.strokeStyle = "#d79aa51f";
        c.lineWidth = 2;
        for (let index = 0; index < 5; index++) {
          c.beginPath();
          c.ellipse(
            510,
            100,
            170 + index * 75,
            420 + index * 30,
            -0.6,
            0,
            Math.PI * 2,
          );
          c.stroke();
        }
        c.fillStyle = "#ffffffed";
        c.font = "600 25px Arial, sans-serif";
        c.fillText("9:41", 40, 59);
        c.fillStyle = "#08070d";
        c.beginPath();
        roundedPath(c, 185, 26, 142, 38, 22);
        c.fill();
        c.fillStyle = "#ffffffd9";
        [10, 15, 21, 28].forEach((value, index) =>
          c.fillRect(383 + index * 7, 52 - value / 2, 4, value / 2),
        );
        c.strokeStyle = "#ffffffd9";
        c.lineWidth = 2;
        c.strokeRect(438, 38, 32, 16);
        c.fillRect(441, 41, 24, 10);
        c.fillRect(471, 43, 3, 6);
        for (let index = 0; index < 8; index++) {
          const x = 35 + (index % 4) * 120,
            y = 316 + Math.floor(index / 4) * 146;
          drawIcon(c, loaded[index], x, y, 82, index);
          c.fillStyle = "#fffe";
          c.font = "16px Arial, sans-serif";
          c.textAlign = "center";
          c.fillText(labels[index], x + 41, y + 108);
          c.textAlign = "start";
        }
        c.fillStyle = "#ffffff20";
        c.beginPath();
        roundedPath(c, 24, 830, 464, 128, 35);
        c.fill();
        [2, 7, 1, 0].forEach((index, slot) =>
          drawIcon(c, loaded[index], 45 + slot * 111, 851, 87, index),
        );
        c.fillStyle = "#ffffffdc";
        c.beginPath();
        roundedPath(c, 179, 995, 154, 6, 4);
        c.fill();
        c.fillStyle = "#ffffffc0";
        c.beginPath();
        c.arc(249, 765, 3, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#ffffff50";
        c.beginPath();
        c.arc(265, 765, 3, 0, Math.PI * 2);
        c.fill();
        screen.texture.needsUpdate = true;
        invalidate();
      }
      const display = new THREE.Mesh(
        surface(2.03, 4.44, 0.29),
        new THREE.MeshBasicMaterial({ map: screen.texture, toneMapped: false }),
      );
      display.position.z = 0.142;
      device.add(display);
      const screenGlass = new THREE.Mesh(
        surface(2.03, 4.44, 0.29),
        new THREE.MeshPhysicalMaterial({
          color: 0x14141a,
          metalness: 0,
          roughness: 0.075,
          clearcoat: 1,
          clearcoatRoughness: 0.045,
          ior: 1.5,
          transparent: true,
          opacity: 0.075,
          depthWrite: false,
          envMapIntensity: 0.75,
        }),
      );
      screenGlass.position.z = 0.146;
      device.add(screenGlass);
      addPhoneDetails(device);
      paintScreen();
      void Promise.all(cinematicAppIcons.map(image)).then((pictures) => {
        if (!disposed) {
          pictures.forEach((picture, index) => {
            loaded[index] = picture;
          });
          paintScreen();
        }
      });
      device.rotation.set(
        -0.05,
        back ? Math.PI + 0.24 : -0.25,
        back ? 0.12 : -0.09,
      );
      phoneObjects.push(device);
      return device;
    }

    function iconCard(index: number, size = 0.82) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(
        solid(size, size, 0.055, size * 0.22),
        new THREE.MeshPhysicalMaterial({
          color: 0x54525e,
          roughness: 0.26,
          metalness: 0.65,
          clearcoat: 0.65,
          clearcoatRoughness: 0.18,
        }),
      );
      group.add(body);
      const icon = canvasTexture(256, 256);
      textures.add(icon.texture);
      drawIcon(icon.context, null, 0, 0, 256, index);
      icon.texture.needsUpdate = true;
      const face = new THREE.Mesh(
        surface(size, size, size * 0.22),
        new THREE.MeshPhysicalMaterial({
          map: icon.texture,
          roughness: 0.34,
          metalness: 0,
          clearcoat: 0.22,
          clearcoatRoughness: 0.25,
          envMapIntensity: 0.23,
        }),
      );
      face.position.z = 0.067;
      group.add(face);
      void image(cinematicAppIcons[index % 8]).then((picture) => {
        if (!disposed) {
          drawIcon(icon.context, picture, 0, 0, 256, index);
          icon.texture.needsUpdate = true;
          invalidate();
        }
      });
      return group;
    }

    function ring(radius: number, color: number, opacity: number) {
      const mesh = new THREE.Mesh(
        new THREE.TorusGeometry(radius, 0.009, 5, 90),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity }),
      );
      mesh.rotation.x = -0.52;
      return mesh;
    }

    function createFile() {
      const group = new THREE.Group();
      const card = new THREE.Mesh(
        solid(1.9, 2.55, 0.11, 0.2),
        new THREE.MeshPhysicalMaterial({
          color: 0x555a64,
          metalness: 0.72,
          roughness: 0.25,
          clearcoat: 0.65,
          clearcoatRoughness: 0.15,
        }),
      );
      group.add(card);
      const face = canvasTexture(384, 512);
      textures.add(face.texture);
      const c = face.context;
      const gradient = c.createLinearGradient(0, 0, 384, 512);
      gradient.addColorStop(0, "#434954");
      gradient.addColorStop(1, "#20242c");
      c.fillStyle = gradient;
      c.fillRect(0, 0, 384, 512);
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
        surface(1.82, 2.46, 0.22),
        new THREE.MeshPhysicalMaterial({
          map: face.texture,
          roughness: 0.3,
          metalness: 0.12,
          clearcoat: 0.8,
          clearcoatRoughness: 0.16,
          envMapIntensity: 0.7,
        }),
      );
      cover.position.z = 0.095;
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
      center.scale.setScalar(0.68);
      center.rotation.z = -0.05;
      stage.add(center);
      for (let index = 0; index < 8; index++) {
        const group = iconCard(index, index % 3 === 0 ? 0.9 : 0.73);
        const angle = (index * Math.PI) / 4;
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
      const inner = ring(2.35, 0xbeb0e5, 0.15);
      orbitRings.push(inner);
      stage.add(inner);
      const outer = ring(2.65, 0x8e72cd, 0.08);
      outer.rotation.z = -0.3;
      orbitRings.push(outer);
      stage.add(outer);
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
          solid(0.65, 0.65, 0.1, 0.16),
          new THREE.MeshStandardMaterial({
            color: 0x7774c6,
            metalness: 0.3,
            roughness: 0.3,
          }),
        ),
      );
      const checkFace = canvasTexture(128, 128);
      textures.add(checkFace.texture);
      const checkContext = checkFace.context;
      checkContext.fillStyle = "#7975d7";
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
      checkSurface.position.z = 0.09;
      check.add(checkSurface);
      check.position.set(0.73, -0.48, 0.6);
      checkObject = check;
      stage.add(check);
      [-0.18, 0.07, 0.32].forEach((x, index) => {
        const point = new THREE.Mesh(
          new THREE.SphereGeometry(0.035 + index * 0.007, 10, 8),
          new THREE.MeshBasicMaterial({
            color: 0xb0a5ed,
            transparent: true,
            opacity: 0.6,
          }),
        );
        point.position.set(x, 0.12, 0.75);
        transferPoints.push(point);
        stage.add(point);
      });
      const arc = ring(2.55, 0x827ac8, 0.14);
      arc.rotation.z = -0.4;
      orbitRings.push(arc);
      stage.add(arc);
    }

    // A soft floor shadow gives the floating product a physical position. It is
    // a single local alpha texture, not an extra render target or blur pass.
    const shadow = canvasTexture(128, 128);
    textures.add(shadow.texture);
    const falloff = shadow.context.createRadialGradient(64, 64, 5, 64, 64, 62);
    falloff.addColorStop(0, "#000000b3");
    falloff.addColorStop(0.38, "#00000073");
    falloff.addColorStop(1, "#00000000");
    shadow.context.fillStyle = falloff;
    shadow.context.fillRect(0, 0, 128, 128);
    shadow.texture.needsUpdate = true;
    const shadowMaterial = new THREE.MeshBasicMaterial({
      map: shadow.texture,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    });
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(variant === "orbit" ? 6.4 : 5.6, 3.2),
      shadowMaterial,
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(0, -2.63, -0.12);
    scene.add(contactShadow);

    stage.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        object.castShadow = materials.every(
          (material) => !material.transparent,
        );
        object.receiveShadow = true;
      }
    });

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
        const motion = still ? 0 : 1;
        const ease = 1 - Math.exp(-delta * 5.5);
        smoothX += ((still ? 0 : pointerX) - smoothX) * ease;
        smoothY += ((still ? 0 : pointerY) - smoothY) * ease;
        smoothProgress += ((still ? 0 : progress) - smoothProgress) * ease;
        const p = still ? 0 : smoothProgress;
        const drift = Math.sin(t * 0.31) * motion;
        stage.rotation.y = p * 0.5 + smoothX * 0.18 + drift * 0.025;
        stage.rotation.x = smoothY * 0.11 + p * 0.07;
        stage.rotation.z = p * -0.065 + Math.sin(t * 0.27) * motion * 0.012;
        stage.position.y = Math.sin(t * 0.58) * motion * 0.09 + p * 0.17;
        stage.position.z = Math.sin(t * 0.35) * motion * 0.06;
        if (phoneObjects.length > 1) {
          const [back, front] = phoneObjects;
          back.rotation.set(
            -0.05 + Math.sin(t * 0.43 + 0.8) * motion * 0.04,
            Math.PI +
              0.24 -
              p * 0.24 +
              Math.sin(t * 0.3 + 0.8) * motion * 0.075,
            0.12 + Math.sin(t * 0.39 + 1.3) * motion * 0.035,
          );
          front.rotation.set(
            -0.05 + Math.sin(t * 0.4 + 0.4) * motion * 0.04,
            -0.25 + p * 0.34 + Math.sin(t * 0.32) * motion * 0.09,
            -0.09 + Math.sin(t * 0.38 + 0.7) * motion * 0.035,
          );
          back.position.set(
            -0.76 - p * 0.14 + drift * 0.025,
            0.12 + Math.cos(t * 0.55 + 1) * motion * 0.07,
            -0.44 + Math.sin(t * 0.41 + 0.5) * motion * 0.045,
          );
          front.position.set(
            0.66 + p * 0.07 + Math.cos(t * 0.34) * motion * 0.035,
            -0.05 + Math.sin(t * 0.52) * motion * 0.1,
            0.28 + Math.cos(t * 0.38) * motion * 0.06,
          );
        } else if (phoneObjects[0]) {
          const device = phoneObjects[0];
          const installer = variant === "installer";
          device.rotation.x = -0.05 + Math.sin(t * 0.42) * motion * 0.035;
          device.rotation.y =
            (installer ? 0.14 : -0.25) + p * 0.2 + drift * 0.08;
          device.rotation.z =
            (installer ? 0.09 : -0.05) + Math.sin(t * 0.38) * motion * 0.04;
          device.position.y =
            (installer ? 0.05 : 0) + Math.sin(t * 0.55 + 0.6) * motion * 0.065;
        }
        for (const { group, angle, phase } of orbitObjects) {
          // A slow complete orbit is visibly alive, with independent depth and
          // ceramic-card pitch rather than all icons wobbling as one flat sheet.
          const orbit = angle + t * 0.085 * motion + p * 0.3;
          group.position.set(
            Math.cos(orbit) *
              (2.1 + Math.sin(t * 0.51 + phase) * motion * 0.055),
            Math.sin(orbit) * 1.98 +
              Math.sin(t * 0.65 + phase) * motion * 0.045,
            Math.sin(orbit * 2 + phase) * 0.3 +
              Math.sin(t * 0.4 + phase) * motion * 0.05,
          );
          group.rotation.set(
            -0.07 + Math.sin(t * 0.43 + phase) * motion * 0.075,
            Math.cos(orbit) * 0.25 + p * 0.12,
            Math.sin(orbit) * 0.13 + Math.sin(t * 0.4 + phase) * motion * 0.06,
          );
        }
        orbitRings.forEach((orbitRing, index) => {
          orbitRing.rotation.x =
            -0.52 + Math.sin(t * 0.24 + index) * motion * 0.08;
          orbitRing.rotation.z = -index * 0.3 + drift * 0.1;
        });
        if (fileObject) {
          fileObject.rotation.set(
            0.05 + Math.sin(t * 0.48 + 0.3) * motion * 0.045,
            -0.27 + p * 0.44 + Math.sin(t * 0.39 + 0.7) * motion * 0.11,
            -0.16 + Math.sin(t * 0.52) * motion * 0.045,
          );
          fileObject.position.set(
            -1.04 + Math.sin(t * 0.38) * motion * 0.065,
            -0.12 + Math.sin(t * 0.7) * motion * 0.1,
            0.53 + Math.cos(t * 0.4) * motion * 0.085,
          );
        }
        if (checkObject) {
          checkObject.position.y =
            -0.48 + Math.sin(t * 0.63 + 1) * motion * 0.065;
          checkObject.rotation.y = Math.sin(t * 0.39 + 0.4) * motion * 0.13;
          checkObject.rotation.z = Math.sin(t * 0.47) * motion * 0.045;
        }
        transferPoints.forEach((point, index) => {
          const phase = ((t * 0.38 + index / 3) % 1) * motion;
          point.position.x = still ? -0.18 + index * 0.25 : -0.26 + phase * 0.8;
          point.position.y = 0.12 + Math.sin(phase * Math.PI) * motion * 0.065;
          point.scale.setScalar(1 + Math.sin(phase * Math.PI) * motion * 0.25);
          (point.material as THREE.MeshBasicMaterial).opacity = still
            ? 0.6
            : Math.sin(phase * Math.PI) * 0.72;
        });
        contactShadow.scale.setScalar(1 + Math.max(0, stage.position.y) * 0.17);
        shadowMaterial.opacity = 0.4 - Math.max(0, stage.position.y) * 0.18;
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
      if (time - previousTime >= interval) {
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
      camera.position.z = Math.max(
        8.7,
        (variant === "phone" ? 8.1 : 8.6) / camera.aspect,
      );
      camera.updateProjectionMatrix();
      sceneProgress();
      renderStatic();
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
    window.addEventListener("tapli:motion-change", activity);
    document.addEventListener("visibilitychange", activity);
    reducedQuery.addEventListener("change", activity);
    mobileQuery.addEventListener("change", resize);
    const release = () => {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      if (invalidation) cancelAnimationFrame(invalidation);
      observer.disconnect();
      resizeObserver.disconnect();
      canvas.removeEventListener("webglcontextlost", contextLost);
      window.removeEventListener("scroll", sceneProgress);
      window.removeEventListener("pointermove", pointer);
      window.removeEventListener("pointerleave", leave);
      window.removeEventListener("tapli:motion-change", activity);
      document.removeEventListener("visibilitychange", activity);
      reducedQuery.removeEventListener("change", activity);
      mobileQuery.removeEventListener("change", resize);
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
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
      scene.environment = null;
      key.shadow.dispose();
      studioTarget?.dispose();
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
