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

// Colours here are authored directly in display space. Analytic studio panels
// are evaluated from the actual view reflection, not a screen-space overlay.
const vertexShader = `
  varying vec2 vUv;
  varying vec3 vNormal, vEye, vPos;
  void main(){
    vUv=uv;
    vec4 p=modelViewMatrix*vec4(position,1.);
    vEye=-p.xyz;
    vNormal=normalMatrix*normal;
    vPos=position;
    gl_Position=projectionMatrix*p;
  }`;
export const common = `
  varying vec2 vUv;
  varying vec3 vNormal,vEye,vPos;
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
  vec3 panels(vec3 r){
    float angle=atan(r.x,r.z);
    float q=angle-r.y*.57+vPos.y*.09;
    float key=q+.85+.44*sin(clock*.81);
    float fill=q-1.22-.38*cos(clock*.69);
    float crown=r.y+.14*r.x-.84;
    vec3 a=vec3(1.,.84,.85)*(strip(key,.108,.118)*.79+spot(key,.59)*.38);
    vec3 b=vec3(.83,.82,1.)*(strip(fill,.042,.088)*.81+spot(fill,.27)*.42);
    vec3 c=vec3(1.,.9,.86)*(.82*strip(crown,.032,.06)+.32*spot(crown,.27));
    vec3 d=vec3(1.,.31,.53)*(.8*spot(abs(angle)-2.46,.21)+.53*spot(r.y+.82,.1));
    return a+b+c+d;
  }
`;

export function studioFinish(
  clock: THREE.IUniform<number>,
  surface: "metal" | "satin" | "glass" | "tile",
  tint = new THREE.Vector3(0.37, 0.09, 0.16),
) {
  const material = new THREE.ShaderMaterial({
    uniforms: { clock, tint: { value: tint } },
    vertexShader,
    fragmentShader:
      common +
      `
      uniform vec3 tint;
      void main(){
        vec3 r=reflected();
        float facing=clamp(dot(normalize(vNormal),normalize(vEye)),0.,1.);
        float grain=noise(vPos.xy*220.)-.5;
        vec3 soft=panels(r);
        vec3 outColor;
        #if defined(SATIN)
          // Brushed burgundy with soft, moving light from the upper left and
          // occlusion from the second handset in front of this one.
          float x=vUv.x, y=vUv.y;
          float d=x*.83-y*.47-.13+.17*sin(clock*.82)+.24*r.x;
          float l=spot(d,.45);
          float occlusion=smoothstep(.43,.88,x+y*.09+.06*sin(clock*.94));
          outColor=mix(vec3(.146,.038,.086),vec3(.345,.077,.156),l);
          outColor+=vec3(.5,.28,.35)*(.21*spot(d+.14,.22)+.23*spot(x-.015,.07));
          outColor+=soft*.041+grain*.016;
          outColor*=1.-.56*occlusion;
        #elif defined(GLASS)
          outColor=vec3(.027,.019,.04)+soft*.061+pow(1.-facing,3.)*.25;
        #else
          float y=vPos.y;
          float gleam=spot(y-1.9*sin(clock*.86)+vPos.x*.62,.58);
          float edge=pow(1.-facing,2.);
          outColor=tint*(.49+.26*sin(y*3.-clock)+.37*gleam);
          outColor+=mix(tint,vec3(1.),.43)*soft*.69;
          outColor+=vec3(.98,.68,.78)*(.19*gleam+edge*.14);
          outColor+=grain*.016;
        #endif
        gl_FragColor=vec4(outColor,1.);
      }
    `,
    defines: { [surface.toUpperCase()]: 1 },
    toneMapped: false,
  });
  return material;
}

/** Separate luminous OLED layer, liquid wallpaper and cover-glass reflection.
 * The art is the transparent app/status texture from the nine catalog icons. */
export function oled(
  clock: THREE.IUniform<number>,
  art: THREE.Texture,
  file = false,
) {
  art.colorSpace = THREE.NoColorSpace;
  return new THREE.ShaderMaterial({
    uniforms: { clock, art: { value: art } },
    vertexShader,
    toneMapped: false,
    defines: file ? { FILE: 1 } : {},
    fragmentShader:
      common +
      `
      uniform sampler2D art;
      void main(){
        vec2 uv0=vUv;
        vec3 r=reflected();
        vec2 p=uv0-.5;
        float t=clock*.65;
        float w=sin(t+.8)*.04;
        vec3 col;
        #ifdef FILE
          float beam=p.x*.72+p.y*.43+.34*sin(t*1.6)+r.x*.24;
          col=mix(vec3(.08,.084,.144),vec3(.41,.44,.55),.3+beam*.48+.26*spot(beam-.2,.24));
          col+=.19*panels(r)+vec3(.28,.22,.46)*spot(beam+.32,.1);
          col+=vec3(.26,.26,.4)*pow(length(p)*1.45,3.);
          col*=.84;
        #else
          // Overlapping arcs of rose-coloured light on smoked glass.
          vec2 pos=vec2(p.x,p.y*2.);
          float upper=length(pos-vec2(-.76-w,.61+w))-.99;
          float fold=length(pos-vec2(.8+w,-.88)) - 1.14;
          float lower=length(pos-vec2(.25,-1.34-w)) - .98;
          col=vec3(.067,.029,.09);
          col+=vec3(.27,.044,.155)*spot(upper+.23,.55);
          col+=vec3(.38,.09,.19)*spot(upper+.047,.10)*(.62-p.x*.27);
          col+=vec3(.31,.052,.17)*spot(fold+.35,.41);
          col+=vec3(.44,.16,.28)*spot(fold,.046)*(.4+p.y*.7);
          col+=vec3(.11,.062,.18)*spot(lower,.18);
          col*=.62+.23*smoothstep(-.4,.15,p.y);
          col+=vec3(.23,.059,.12)*spot(fold+.05,.014)*smoothstep(-.44,.16,p.x);
        #endif
        vec4 icon=texture2D(art,uv0);
        col=mix(col,icon.rgb,icon.a);
        float box=p.x+.63*p.y+.4*r.x+.56*sin(t*.97);
        col+=vec3(1.,.88,.94)*(.072*strip(box+.28,.19,.015)+.045*spot(box+.105,.047))*(.63+p.y*.45);
        col+=vec3(.56,.64,1.)*.068*spot(box-.47,.045);
        col+=.031*panels(r);
        gl_FragColor=vec4(col,1.);
      }
    `,
  });
}
