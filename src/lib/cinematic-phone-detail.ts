import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { common, machinedShell } from "./cinematic-studio";

type Clock = THREE.IUniform<number>;

const centers = [
  [-0.677, 1.855],
  [-0.06, 1.503],
  [-0.677, 1.139],
];

// One shader for the different finishes. Only the machined collars supply
// per-vertex tints. Other parts use Three's default white color attribute.
function finish(clock: Clock, tint: number, polish: number, shelf = false) {
  return new THREE.ShaderMaterial({
    toneMapped: false,
    vertexColors: true,
    uniforms: {
      clock,
      tint: { value: new THREE.Color(tint).convertLinearToSRGB() },
      polish: { value: polish },
      shelf: { value: shelf },
      centers: { value: centers.map(([x, y]) => new THREE.Vector2(x, y)) },
    },
    vertexShader: `
      varying vec3 vNormal, vEye, vPos, vBand;
      varying vec2 vUv;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        vEye=-p.xyz;
        vNormal=normalMatrix*normal;
        vPos=position;
        vBand=color;
        vUv=uv;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:
      common +
      `
      varying vec3 vBand;
      uniform vec3 tint;
      uniform float polish;
      uniform bool shelf;
      uniform vec2 centers[3];
      void main(){
        vec3 n=normalize(vNormal);
        vec3 r=reflected();
        float light=max(0.,dot(n,vec3(-.57,.65,.49)));
        float band=spot(vPos.x-.43*vPos.y+.38+.5*sin(clock*.81)+.4*r.x,.46);
        vec3 base=tint*vBand;
        vec3 c=base*(.48+.65*light+.28*band);
        c+=mix(base,vec3(1.,.92,.93),.49)*panels(r)*polish;
        if(shelf){
          // Contact shadows at the collars, plus the key light rolling
          // across the fillet of the raised camera shelf.
          vec2 pos=vPos.xy+vec2(.02,.035);
          float d=distance(pos,centers[0]);
          d=min(d,distance(pos,centers[1]));
          d=min(d,distance(pos,centers[2]));
          c+=vec3(.11,.057,.083)*band+panels(r)*.33*(1.-abs(n.z));
          c*=.39+.61*smoothstep(.262,.383,d);
          c+=(noise(vPos.xy*220.)-.5)*.021;
        }
        gl_FragColor=vec4(c,1.);
      }
    `,
  });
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

// The three lens covers occupy only a few hundred pixels on mobile. Evaluate
// the recessed aperture, optical coating and glints in one opaque pass. Inner
// and outer reflections move differently with the viewing angle.
function opticalGlass(clock: Clock) {
  return new THREE.ShaderMaterial({
    toneMapped: false,
    uniforms: { clock },
    vertexShader: `
      varying vec2 eye;
      varying vec2 point;
      void main() {
        vec4 p = modelViewMatrix * vec4(position,1.0);
        eye = (normalize(-p.xyz) * mat3(modelViewMatrix)).xy;
        point = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: `
      uniform float clock;
      varying vec2 eye;
      varying vec2 point;
      float spot(vec2 d, vec2 scale) {
        vec2 s = d / scale;
        return exp(-dot(s,s));
      }
      void main() {
        float r = length(point);
        vec2 inner = point - 0.24 * eye;
        float iris = length(inner);
        float aa = max(fwidth(r), 0.012);
        vec3 c = vec3(0.0024,0.0028,0.0040);
        c += vec3(0.006,0.009,0.015) * (1.0 - smoothstep(0.3,0.63,iris));
        c *= 0.2 + 0.8 * smoothstep(0.235-aa,0.235+aa,iris);
        c += vec3(0.018,0.022,0.044) * (1.0 - smoothstep(0.0,aa+0.02,abs(iris-0.42)));
        vec2 glint = point + 0.41 * eye + .085 * vec2(sin(clock*.81),cos(clock*.69));
        c += vec3(0.04,0.13,0.33) * spot(glint - vec2(-0.15,0.12),vec2(0.085,0.165));
        c += vec3(0.26,0.44,0.61) * spot(glint - vec2(-0.18,0.18),vec2(0.065,0.09));
        c += vec3(0.12,0.035,0.24) * spot(inner - vec2(0.12,-0.23),vec2(0.16,0.055));
        c += vec3(0.022,0.066,0.085) * spot(inner - vec2(0.26,0.015),vec2(0.046,0.12));
        c += vec3(0.065,0.062,0.078) * spot(glint - vec2(-0.55,0.65),vec2(0.38,0.19));
        c += vec3(0.034,0.026,0.038) * spot(glint - vec2(0.69,-0.56),vec2(0.35,0.32));
        c *= 1.0 - 0.63 * smoothstep(0.83,0.94,r);
        c += vec3(0.035,0.025,0.036) * smoothstep(0.95-aa,0.95+aa,r);
        gl_FragColor = vec4(c,1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

// Rotate the stepped cross-section around each optical axis, with a bright
// chamfer between the satin red collar and the dark inner seal.
function lensMount() {
  const profile = [
    [0.318, 0.222, 0x210c16],
    [0.316, 0.235, 0x2d0b1c],
    [0.295, 0.243, 0x57182c],
    [0.29, 0.255, 0x993e5e],
    [0.29, 0.307, 0x933854],
    [0.287, 0.318, 0xe899ae],
    [0.279, 0.324, 0xffc7cf],
    [0.27, 0.325, 0xb85573],
    [0.258, 0.325, 0x8e3f54],
    [0.255, 0.323, 0x31232b],
    [0.25, 0.319, 0x151318],
    [0.247, 0.308, 0x08070b],
  ];
  const geometry = new THREE.LatheGeometry(
    profile.map(([r, z]) => new THREE.Vector2(r, z)),
    48,
  );
  const colors = profile.map(([, , color]) =>
    new THREE.Color(color).convertLinearToSRGB(),
  );
  const attr = new THREE.Float32BufferAttribute(
    new Float32Array(geometry.getAttribute("position").count * 3),
    3,
  );
  for (let i = 0; i < attr.count; i++) {
    const color = colors[i % colors.length];
    attr.setXYZ(i, color.r, color.g, color.b);
  }
  geometry.setAttribute("color", attr);
  return geometry.rotateX(Math.PI / 2);
}

function polishedInlay() {
  const fruit = new THREE.Shape();
  fruit.moveTo(0, 0.158);
  fruit.bezierCurveTo(-0.037, 0.158, -0.071, 0.2, -0.139, 0.184);
  fruit.bezierCurveTo(-0.321, 0.142, -0.261, -0.113, -0.145, -0.224);
  fruit.bezierCurveTo(-0.099, -0.267, -0.046, -0.221, 0.003, -0.221);
  fruit.bezierCurveTo(0.078, -0.221, 0.127, -0.325, 0.239, -0.093);
  fruit.bezierCurveTo(0.134, -0.044, 0.122, 0.079, 0.222, 0.135);
  fruit.bezierCurveTo(0.13, 0.241, 0.052, 0.158, 0, 0.158);
  const leaf = new THREE.Shape();
  leaf.moveTo(0.006, 0.195);
  leaf.bezierCurveTo(0.008, 0.266, 0.046, 0.32, 0.13, 0.34);
  leaf.bezierCurveTo(0.13, 0.265, 0.081, 0.201, 0.006, 0.195);
  const shape = new THREE.ExtrudeGeometry([fruit, leaf], {
    depth: 0.002,
    bevelSize: 0.003,
    bevelThickness: 0.002,
    bevelSegments: 1,
    curveSegments: 9,
  });
  return shape.translate(0, -0.156, 0.134);
}

function rearDetails(hardware: THREE.Group, clock: Clock) {
  // Coordinates from the rear, with the optical axis pointing toward +Z.
  const back = new THREE.Group();
  back.rotation.y = Math.PI;
  hardware.add(back);
  back.add(new THREE.Mesh(polishedInlay(), finish(clock, 0x71283e, 0.46)));
  const shelf = machinedShell(1.397, 1.487, 0.096, 0.288, 0.036);
  shelf.translate(-0.348, 1.497, 0.18);
  back.add(new THREE.Mesh(shelf, finish(clock, 0x581631, 0.17, true)));

  const mount = lensMount();
  const cover = new THREE.CircleGeometry(0.251, 48);
  const mounts = centers.map(([x, y]) => mount.clone().translate(x, y, 0));
  const covers = centers.map(([x, y]) => cover.clone().translate(x, y, 0.317));
  back.add(
    new THREE.Mesh(mergeGeometries(mounts)!, finish(clock, 0xffffff, 0.95)),
  );
  back.add(new THREE.Mesh(mergeGeometries(covers)!, opticalGlass(clock)));

  const flash = new THREE.CircleGeometry(0.102, 32);
  flash.translate(-0.062, 1.991, 0.236);
  back.add(new THREE.Mesh(flash, finish(clock, 0xfee8d3, 0.31)));
  const trim = mergeGeometries([
    new THREE.TorusGeometry(0.104, 0.01, 6, 32).translate(-0.062, 1.991, 0.233),
    new THREE.TorusGeometry(0.047, 0.003, 5, 24).translate(
      -0.062,
      1.991,
      0.237,
    ),
    new THREE.TorusGeometry(0.115, 0.007, 5, 32).translate(-0.062, 1.01, 0.231),
  ])!;
  back.add(new THREE.Mesh(trim, finish(clock, 0x9b576e, 0.73)));
  const sensors = mergeGeometries([
    new THREE.CircleGeometry(0.113, 32).translate(-0.062, 1.01, 0.23),
    new THREE.CircleGeometry(0.019, 12).translate(0.122, 1.112, 0.23),
  ])!;
  back.add(new THREE.Mesh(sensors, finish(clock, 0x0b090f, 0.054)));
}

/** Batch stationary components by finish. The front views never turn far
 * enough to reveal the back of the device, so skip the entire rear assembly.
 */
export function addPhoneDetails(
  device: THREE.Group,
  rearFacing = false,
  clock: Clock = { value: 0 },
): void {
  const hardware = new THREE.Group();
  hardware.name = "phone-mechanical-details";
  device.add(hardware);
  if (rearFacing) rearDetails(hardware, clock);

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
        .translate(side * 1.127, y, 0),
    );
    metal.push(
      roundedSolid(0.084, height, 0.015, 0.041)
        .rotateY(quarter)
        .translate(side * 1.139, y, 0),
    );
  }
  if (!rearFacing) {
    inserts.push(
      roundedSolid(0.397, 0.014, 0.003, 0.007, 0.002).translate(
        0,
        2.242,
        0.135,
      ),
    );
  }
  for (const side of [-1, 1]) {
    for (const y of [-1.57, 1.694]) {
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
    new THREE.Mesh(mergeGeometries(metal)!, finish(clock, 0x90344f, 0.79)),
  );
  hardware.add(
    new THREE.Mesh(mergeGeometries(inserts)!, finish(clock, 0x0d0911, 0.015)),
  );
  hardware.add(
    new THREE.Mesh(mergeGeometries(antennae)!, finish(clock, 0x462235, 0.09)),
  );
}
