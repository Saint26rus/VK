import * as THREE from "three";

function roundedSolid(
  width: number,
  height: number,
  depth: number,
  radius: number,
) {
  const shape = new THREE.Shape();
  const x = -width / 2;
  const y = -height / 2;
  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + radius);
  shape.lineTo(x + width, y + height - radius);
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  shape.lineTo(x + radius, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps: 1,
    bevelEnabled: true,
    bevelSize: 0.008,
    bevelThickness: 0.008,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
}

/** Small mechanical details, shaded by the scene's studio environment.
 * This is a generic product illustration, not a measured model of a device.
 */
export function addPhoneDetails(device: THREE.Group): void {
  const hardware = new THREE.Group();
  hardware.name = "phone-mechanical-details";
  device.add(hardware);

  const satinMetal = new THREE.MeshStandardMaterial({
    color: 0x79606a,
    metalness: 0.94,
    roughness: 0.29,
    envMapIntensity: 0.8,
  });
  const edgeMetal = new THREE.MeshStandardMaterial({
    color: 0x392a32,
    metalness: 0.93,
    roughness: 0.2,
    envMapIntensity: 0.95,
  });
  const darkPolymer = new THREE.MeshStandardMaterial({
    color: 0x090b0e,
    metalness: 0.04,
    roughness: 0.65,
  });
  const cameraPlate = new THREE.MeshPhysicalMaterial({
    color: 0x472934,
    metalness: 0.27,
    roughness: 0.38,
    clearcoat: 0.4,
    clearcoatRoughness: 0.23,
    envMapIntensity: 0.75,
  });
  const barrel = new THREE.MeshStandardMaterial({
    color: 0x17171c,
    metalness: 0.72,
    roughness: 0.3,
    envMapIntensity: 0.65,
  });
  const opticalInterior = new THREE.MeshBasicMaterial({ color: 0x050b10 });
  const apertureMaterial = new THREE.MeshBasicMaterial({ color: 0x010204 });
  // A shallow convex cover reveals recessed optics while taking real softbox
  // highlights. Alpha blending avoids the extra full-scene transmission pass.
  const opticalGlass = new THREE.MeshPhysicalMaterial({
    color: 0x18272b,
    metalness: 0,
    roughness: 0.08,
    clearcoat: 0.8,
    clearcoatRoughness: 0.055,
    ior: 1.52,
    specularIntensity: 0.8,
    specularColor: 0x9ec2c2,
    envMapIntensity: 0.7,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
  });
  const insulation = new THREE.MeshStandardMaterial({
    color: 0x99828a,
    roughness: 0.8,
    metalness: 0,
  });

  const optics = new THREE.Group();
  // Compress protrusion around the rear glass rather than enlarging the body.
  optics.scale.z = 0.76;
  optics.position.z = -0.132 * (1 - 0.76);
  hardware.add(optics);

  const plate = new THREE.Mesh(
    roundedSolid(1.23, 1.35, 0.075, 0.235),
    cameraPlate,
  );
  plate.position.set(0.37, 1.36, -0.188);
  optics.add(plate);

  const footGeometry = new THREE.CylinderGeometry(0.254, 0.261, 0.035, 32);
  const barrelGeometry = new THREE.CylinderGeometry(0.237, 0.248, 0.065, 32);
  const rimGeometry = new THREE.TorusGeometry(0.234, 0.011, 6, 48);
  const recessGeometry = new THREE.CircleGeometry(0.218, 40);
  const irisGeometry = new THREE.TorusGeometry(0.145, 0.008, 5, 40);
  const apertureGeometry = new THREE.CircleGeometry(0.088, 32);
  const coverGeometry = new THREE.SphereGeometry(
    0.218,
    32,
    10,
    0,
    Math.PI * 2,
    0,
    Math.PI / 2,
  );
  coverGeometry.scale(1, 0.11, 1);

  for (const [x, y] of [
    [0.7, 1.73],
    [0.08, 1.34],
    [0.7, 0.99],
  ]) {
    const foot = new THREE.Mesh(footGeometry, edgeMetal);
    foot.rotation.x = Math.PI / 2;
    foot.position.set(x, y, -0.235);
    optics.add(foot);

    const housing = new THREE.Mesh(barrelGeometry, barrel);
    housing.rotation.x = Math.PI / 2;
    housing.position.set(x, y, -0.275);
    optics.add(housing);

    const rim = new THREE.Mesh(rimGeometry, satinMetal);
    rim.position.set(x, y, -0.309);
    optics.add(rim);

    const recess = new THREE.Mesh(recessGeometry, opticalInterior);
    recess.rotation.y = Math.PI;
    recess.position.set(x, y, -0.31);
    optics.add(recess);

    const iris = new THREE.Mesh(irisGeometry, edgeMetal);
    iris.position.set(x, y, -0.312);
    optics.add(iris);

    const aperture = new THREE.Mesh(apertureGeometry, apertureMaterial);
    aperture.rotation.y = Math.PI;
    aperture.position.set(x, y, -0.313);
    optics.add(aperture);

    const cover = new THREE.Mesh(coverGeometry, opticalGlass);
    // SphereGeometry's pole points along +Y. Turn it toward the back (-Z).
    cover.rotation.x = -Math.PI / 2;
    cover.position.set(x, y, -0.315);
    optics.add(cover);
  }

  const flashTrim = new THREE.Mesh(
    new THREE.TorusGeometry(0.078, 0.006, 5, 24),
    satinMetal,
  );
  flashTrim.position.set(0.08, 1.83, -0.239);
  optics.add(flashTrim);
  const flash = new THREE.Mesh(
    new THREE.CircleGeometry(0.071, 24),
    new THREE.MeshPhysicalMaterial({
      color: 0xe9e0ca,
      roughness: 0.6,
      clearcoat: 0.2,
      clearcoatRoughness: 0.4,
      emissive: 0x393125,
      emissiveIntensity: 0.025,
    }),
  );
  flash.rotation.y = Math.PI;
  flash.position.set(0.08, 1.83, -0.24);
  optics.add(flash);
  const sensor = new THREE.Mesh(
    new THREE.CircleGeometry(0.072, 24),
    opticalInterior,
  );
  sensor.rotation.y = Math.PI;
  sensor.position.set(0.07, 0.91, -0.237);
  optics.add(sensor);
  const microphone = new THREE.Mesh(
    new THREE.CircleGeometry(0.018, 12),
    darkPolymer,
  );
  microphone.rotation.y = Math.PI;
  microphone.position.set(0.08, 1.59, -0.239);
  optics.add(microphone);

  const buttonGeometry = roundedSolid(0.075, 0.59, 0.029, 0.031);
  for (const [x, y, scale] of [
    [-1.158, 0.93, 0.56],
    [-1.158, 0.29, 0.92],
    [1.158, 0.5, 1.12],
  ]) {
    const button = new THREE.Mesh(buttonGeometry, satinMetal);
    button.rotation.y = Math.PI / 2;
    button.scale.y = scale;
    button.position.set(x, y, 0);
    hardware.add(button);
  }

  const antennaGeometry = new THREE.BoxGeometry(0.028, 0.025, 0.155);
  for (const x of [-1.139, 1.139]) {
    for (const y of [-1.5, 1.55]) {
      const gap = new THREE.Mesh(antennaGeometry, insulation);
      gap.position.set(x, y, 0);
      hardware.add(gap);
    }
  }

  const port = new THREE.Mesh(
    roundedSolid(0.34, 0.07, 0.012, 0.031),
    darkPolymer,
  );
  port.rotation.x = Math.PI / 2;
  port.position.set(0, -2.358, 0);
  hardware.add(port);
  const tongue = new THREE.Mesh(
    roundedSolid(0.23, 0.015, 0.014, 0.006),
    edgeMetal,
  );
  tongue.rotation.x = Math.PI / 2;
  tongue.position.set(0, -2.367, 0);
  hardware.add(tongue);

  const grilleGeometry = new THREE.CircleGeometry(0.017, 10);
  for (const side of [-1, 1]) {
    for (let index = 0; index < 5; index++) {
      const hole = new THREE.Mesh(grilleGeometry, darkPolymer);
      hole.rotation.x = Math.PI / 2;
      hole.position.set(side * (0.45 + index * 0.095), -2.367, 0);
      hardware.add(hole);
    }
  }
}
