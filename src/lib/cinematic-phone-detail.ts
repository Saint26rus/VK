import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { brushed, handsetFinish, machinedShell } from "./cinematic-studio";

type Clock = THREE.IUniform<number>;

function finish(clock: Clock, tint: number, polish: number) {
  const color = new THREE.Color(tint).convertLinearToSRGB();
  return brushed(
    clock,
    new THREE.Vector3(color.r, color.g, color.b),
    1 - polish,
  );
}

function roundedSolid(
  width: number,
  height: number,
  depth: number,
  radius: number,
  bevel = 0.006,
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
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 7,
  });
  return geometry.translate(0, 0, -depth / 2);
}

/** Coordinates measured on the rear part of titanium.webp. The shelf, barrel
 * cross-sections and recessed lens covers project independently as the
 * handset rotates. Radii follow the physical scale of the full case. */
function rearDetails(
  hardware: THREE.Group,
  clock: Clock,
  plate: THREE.Texture,
) {
  const x = (px: number) => ((px - 337) * 2.26) / 552;
  const y = (py: number) => ((621 - py) * 4.69) / 1194;
  const shelf = machinedShell(2.012, 1.254, 0.088, 0.314, 0.03);
  shelf.translate(0, y(216), 0.171);
  hardware.add(new THREE.Mesh(shelf, handsetFinish(clock, plate, "shelf")));
  const profile = [
    [0.276, 0.209],
    [0.276, 0.216],
    [0.267, 0.226],
    [0.266, 0.285],
    [0.262, 0.296],
    [0.252, 0.299],
    [0.236, 0.299],
    [0.232, 0.294],
    [0.229, 0.286],
  ];
  const collar = new THREE.LatheGeometry(
    profile.map(([r, z]) => new THREE.Vector2(r, z)),
    64,
  ).rotateX(Math.PI / 2);
  const glass = new THREE.CircleGeometry(0.233, 64);
  const centers = [
    [175, 139],
    [318, 218],
    [176, 294],
  ];
  const barrels = centers.map(([u, v]) =>
    collar.clone().translate(x(u), y(v), 0),
  );
  const lenses = centers.map(([u, v]) =>
    glass.clone().translate(x(u), y(v), 0.289),
  );
  hardware.add(
    new THREE.Mesh(
      mergeGeometries(barrels)!,
      handsetFinish(clock, plate, "collar"),
    ),
    new THREE.Mesh(
      mergeGeometries(lenses)!,
      handsetFinish(clock, plate, "lens"),
    ),
  );
}

/** Batch stationary components by finish. The front views never turn far
 * enough to reveal the back of the device, so skip the entire rear assembly.
 */
export function addPhoneDetails(
  device: THREE.Group,
  rearFacing: boolean,
  clock: Clock,
  plate: THREE.Texture,
): void {
  const hardware = new THREE.Group();
  hardware.name = "phone-mechanical-details";
  device.add(hardware);
  if (rearFacing) rearDetails(hardware, clock, plate);

  const metal: THREE.BufferGeometry[] = [];
  const inserts: THREE.BufferGeometry[] = [];
  const antennae: THREE.BufferGeometry[] = [];
  const quarter = Math.PI / 2;
  for (const [side, y, height] of [
    [-1, 1.345, 0.253],
    [-1, 0.637, 0.47],
    [-1, 0.018, 0.47],
    [1, 0.58, 0.61],
  ]) {
    inserts.push(
      roundedSolid(0.103, height + 0.025, 0.008, 0.049)
        .rotateY(quarter)
        .translate((rearFacing ? -side : side) * 1.127, y, 0),
    );
    metal.push(
      roundedSolid(0.084, height, 0.015, 0.041)
        .rotateY(quarter)
        .translate((rearFacing ? -side : side) * 1.139, y, 0),
    );
  }
  for (const side of [-1, 1]) {
    for (const y of [-1.846, 1.846]) {
      antennae.push(
        new THREE.BoxGeometry(0.008, 0.025, 0.196).translate(
          side * 1.127,
          y,
          0,
        ),
      );
    }
    for (let i = 0; i < 5; i++) {
      inserts.push(
        new THREE.CircleGeometry(0.021, 12)
          .rotateX(quarter)
          .translate(side * (0.43 + i * 0.095), -2.346, 0)
          .toNonIndexed(),
      );
    }
    inserts.push(
      new THREE.CircleGeometry(0.013, 10)
        .rotateX(quarter)
        .translate(side * 0.305, -2.346, 0)
        .toNonIndexed(),
    );
  }
  inserts.push(
    roundedSolid(0.34, 0.073, 0.006, 0.034)
      .rotateX(quarter)
      .translate(0, -2.342, 0),
  );
  metal.push(
    roundedSolid(0.233, 0.012, 0.004, 0.006, 0.002)
      .rotateX(quarter)
      .translate(0, -2.352, 0),
  );
  hardware.add(
    new THREE.Mesh(mergeGeometries(metal)!, finish(clock, 0x743d43, 0.79)),
  );
  hardware.add(
    new THREE.Mesh(mergeGeometries(inserts)!, finish(clock, 0x0d0911, 0.015)),
  );
  hardware.add(
    new THREE.Mesh(mergeGeometries(antennae)!, finish(clock, 0x462235, 0.09)),
  );
}
