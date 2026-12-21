import * as THREE from "three";

/** Continuous fillet normals keep the reflected strips smooth, even on a
 * small display. The long flat faces and the bend have separate vertices. */
export function machinedShell(
  width: number,
  height: number,
  depth: number,
  radius: number,
  fillet: number,
) {
  const pos: number[] = [],
    normals: number[] = [],
    indices: number[] = [];
  const curve = 14,
    bevel = 5,
    count = 4 * (curve + 1);
  const half = depth / 2;
  for (let side = 0; side < 2; side++) {
    for (let b = 0; b <= bevel; b++) {
      const t = ((side - 1 + b / bevel) * Math.PI) / 2;
      const r = radius - fillet * (1 - Math.cos(t));
      const z = (side ? 1 : -1) * (half - fillet) + fillet * Math.sin(t);
      const base = pos.length / 3;
      for (let i = 0; i < count; i++) {
        const quadrant = Math.floor(i / (curve + 1));
        const a = ((quadrant + (i % (curve + 1)) / curve) * Math.PI) / 2;
        const x = Math.cos(a),
          y = Math.sin(a);
        pos.push(
          (quadrant === 0 || quadrant === 3 ? 1 : -1) * (width / 2 - radius) +
            x * r,
          (quadrant < 2 ? 1 : -1) * (height / 2 - radius) + y * r,
          z,
        );
        normals.push(x * Math.cos(t), y * Math.cos(t), Math.sin(t));
        const u = base + i,
          v = base + ((i + 1) % count);
        if (base) indices.push(u - count, v - count, u, v - count, v, u);
        if (i > 1 && side === 0 && b === 0) indices.push(base, u, u - 1);
        if (i > 1 && side === 1 && b === bevel) indices.push(base, u - 1, u);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

// The colour plate is a square 1254 px studio texture. Object-space mapping
// keeps its registration across the separate shelf, collars, glass and frame.
const vertexShader = `
  varying vec2 vUv;
  varying vec3 vNormal, vEye, vPos, vLocalNormal;
  void main(){
    vUv=uv;
    vec4 p=modelViewMatrix*vec4(position,1.);
    vEye=-p.xyz;
    vNormal=normalMatrix*normal;
    vLocalNormal=normal;
    vPos=position;
    gl_Position=projectionMatrix*p;
  }`;
const common = `
  varying vec2 vUv;
  varying vec3 vNormal,vEye,vPos,vLocalNormal;
  uniform float clock;
  float spot(float d,float width){float x=d/width;return exp(-x*x);}
  float strip(float v,float width,float blur){return 1.-smoothstep(width,width+blur,abs(v));}
  float noise(vec2 p){
    vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  vec3 reflected(){
    return reflect(-normalize(vEye),normalize(vNormal));
  }
  // Two diffused strip lights, separated by black flags. The large falloff
  // widths avoid a chain of aliasing highlights along the rounded bevel.
  vec3 softboxes(vec3 r){
    float u=atan(r.x,r.z)+.18*r.y+.11*vPos.y;
    float key=u+1.23+.32*sin(clock*.47);
    float edge=u-1.71-.21*sin(clock*.42);
    float broad=spot(key,.48)*(.34+.5*smoothstep(-1.6,1.9,vPos.y));
    float bounce=spot(r.y-.88,.17)*.37+spot(r.y+.85,.19)*.055;
    return vec3(1.,.945,.907)*(broad+bounce)+
       vec3(.92,.93,1.)*spot(edge,.24)*.39;
  }
  vec3 rail(vec3 r,vec3 base){
    float y=vPos.y;
    float k=spot(y+1.8*sin(clock*.51)+.45*vPos.x,.85);
    return base*(.37+k*.39+.16*y)+
        softboxes(r)*mix(base,vec3(.88,.82,.8),.54)
        +vec3(.09,.076,.068)*k;
  }
`;

type Clock = THREE.IUniform<number>;
type Finish = "front" | "back" | "shelf" | "lens" | "collar";

export function handsetFinish(
  clock: Clock,
  plate: THREE.Texture,
  finish: Finish,
  icons?: THREE.Texture,
) {
  return new THREE.ShaderMaterial({
    vertexShader,
    uniforms: {
      clock,
      plate: { value: plate },
      icons: { value: icons ?? null },
    },
    toneMapped: false,
    defines: { [finish.toUpperCase() + "_FINISH"]: 1 },
    fragmentShader:
      common +
      `
      uniform sampler2D plate, icons;
      void main(){
        vec3 r=reflected();
        float front=normalize(vLocalNormal).z;
        vec2 face=vPos.xy/vec2(2.26,4.69)+.5;
        vec3 edge=rail(r,vec3(.288,.134,.15));
        vec3 col;
        #if defined(FRONT_FINISH)
          vec2 uv0=vec2(640.,36.)+face*vec2(551.,1194.);
          col=texture2D(plate,uv0/1254.).rgb;
          vec4 ui=texture2D(icons,face);
          col=mix(col,ui.rgb*.975,ui.a);
          vec2 p=face-.5;
          float span=p.x+.68*p.y+.64*r.x+.32*sin(clock*.5);
          float panel=.072*strip(span+.53,.23,.041)+.041*spot(span+.28,.08);
          float rim=.11*spot(p.x-.41+.45*r.x,.12)*smoothstep(.0,.48,p.y);
          col+=vec3(.91,.954,1.)*((.5+p.y)*panel+rim);
          col=mix(edge,col,smoothstep(.03,.78,front));
        #else
          vec2 pix=vec2(61.,36.)+face*vec2(552.,1194.);
          vec3 albedo=texture2D(plate,pix/1254.).rgb;
          float pass=spot(r.x+.28*vPos.y+.32*sin(clock*.5)+.28,.6);
          #if defined(LENS_FINISH)
            // Coated lens cover. The internal barrel remains stationary while
            // this narrow reflection follows the optical axis of each camera.
            vec2 lens=vUv*2.-1.;
            float shine=spot(lens.x-.37*lens.y+.29*r.x+.65,.27)*spot(lens.y-.45+.32*r.y,.42);
            col=albedo*(.86+.25*pass)+vec3(.13,.154,.18)*shine;
          #elif defined(COLLAR_FINISH)
            col=mix(edge*.68,albedo*.93+.17*softboxes(r),smoothstep(.1,.94,front));
          #else
            float contact=smoothstep(.25,1.06,face.x+.035*vPos.y+.06*r.x);
            col=albedo*(.82+.24*pass)*(1.-.38*contact);
            col+=vec3(.042,.035,.032)*pass;
            #if defined(SHELF_FINISH)
              col=mix(edge*.57,col,smoothstep(.08,.84,front));
            #else
              col=mix(edge,col,smoothstep(.02,.85,front));
            #endif
          #endif
        #endif
        gl_FragColor=vec4(col,1.);
      }
    `,
  });
}

// Brushed edges and a single neutral softbox on the ceramic tiles.
export function brushed(clock: Clock, tint: THREE.Vector3, roughness = 0.45) {
  return new THREE.ShaderMaterial({
    vertexShader,
    toneMapped: false,
    uniforms: { clock, tint: { value: tint }, roughness: { value: roughness } },
    fragmentShader:
      common +
      `
      uniform vec3 tint;
      uniform float roughness;
      void main(){
        vec3 r=reflected();
        vec3 col=rail(r,tint)*(1.-roughness*.65);
        col+=tint*.12+vec3((noise(vPos.xy*90.)-.5)*.009);
        gl_FragColor=vec4(col,1.);
      }
    `,
  });
}

export function enamel(clock: Clock, art: THREE.Texture, file = false) {
  art.colorSpace = THREE.NoColorSpace;
  return new THREE.ShaderMaterial({
    uniforms: { clock, art: { value: art } },
    vertexShader,
    toneMapped: false,
    defines: file ? { FILE_SURFACE: 1 } : {},
    fragmentShader:
      common +
      `
      uniform sampler2D art;
      void main(){
        vec2 p=vUv-.5;
        vec3 r=reflected();
        float beam=.45*r.x+p.x*.72+p.y*.47+.23*sin(clock*.63);
        vec4 icon=texture2D(art,vUv);
        vec3 col;
        #ifdef FILE_SURFACE
          float grain=noise(vec2(vPos.x*17.,vPos.y*770.))-.5;
          col=mix(vec3(.067,.064,.08),vec3(.26,.26,.29),.39+beam*.34+.21*spot(beam-.2,.3));
          col+=vec3(.14,.125,.11)*spot(beam+.28,.24)+grain*.031;
          col=mix(col,icon.rgb*.88,icon.a);
        #else
          float light=.86+.11*r.y-.058*length(p);
          col=icon.rgb*light+.026;
        #endif
        col+=.13*softboxes(r)+vec3(.077,.071,.061)*spot(beam+.44,.105);
        gl_FragColor=vec4(col,1.);
      }
    `,
  });
}
