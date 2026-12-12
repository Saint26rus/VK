import * as THREE from "three";
import type { CinematicSceneVariant } from "@/components/cinematic-scene";

/** Translucent ribbons in world space. A strip changes from a soft halo into a
 * bright travelling filament, and disappears behind opaque parts of the rig. */
export function addStudioLights(
  scene: THREE.Scene,
  stage: THREE.Group,
  variant: CinematicSceneVariant,
  clock: THREE.IUniform<number>,
) {
  const tone =
    variant === "phone"
      ? new THREE.Vector3(1, 0.27, 0.54)
      : variant === "orbit"
        ? new THREE.Vector3(0.56, 0.38, 1)
        : new THREE.Vector3(0.38, 0.57, 1);
  const shared = { clock, tint: { value: tone } };
  const transparent = {
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
  };
  const tracks: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1, 160, 1),
      new THREE.ShaderMaterial({
        ...transparent,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        uniforms: { ...shared, layer: { value: i } },
        vertexShader: `
          varying vec2 coord;
          uniform float layer,clock;
          void main(){
            float a=uv.x*6.2831853;
            float v=uv.y*2.-1.;
            float r=2.81+.16*layer+v*.23;
            coord=vec2(a,v);
            vec3 p=vec3(r*cos(a),r*sin(a),.12*sin(2.*a+clock*.61));
            gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
          }`,
        fragmentShader: `
          varying vec2 coord;
          uniform vec3 tint;
          uniform float layer,clock;
          void main(){
            float a=coord.x-clock*(.84+layer*.25)-3.*layer;
            float v=abs(coord.y);
            float head=pow(.5+.5*cos(a),44.);
            float pulse=pow(.5+.5*cos(a+.6),5.);
            float blur=.5*fwidth(coord.y);
            float core=1.-smoothstep(.007,.03+blur,v);
            float body=(core*.44+.21*exp(-v*10.)+.045*exp(-v*3.))*(.22+.78*pulse);
            float flare=(core+.32*exp(-v*6.))*head;
            vec3 hue=mix(tint,vec3(.69,.61,1.),layer*.66);
            gl_FragColor=vec4(mix(hue,vec3(1.),.52*head), (body+flare*.88)*(1.-layer*.35));
          }`,
      }),
    );
    ring.frustumCulled = false;
    // Leave enough depth for the entire sweep to clear the front glass.
    ring.position.z = (variant === "orbit" ? -1.54 : -3.1) - i * 0.38;
    stage.add(ring);
    tracks.push(ring);
  }
  // Individually drifting dust grains, in one draw call.
  const scatter = new THREE.BufferGeometry();
  const data = [];
  for (let n = 0; n < 92; n++) {
    const a = n * 2.399963,
      r = 1.7 + (1.6 * ((n * 37) % 89)) / 89;
    data.push(
      Math.cos(a) * r,
      Math.sin(a) * r * 0.76,
      Math.sin(n * 17.53) * 1.24 - 0.6,
    );
  }
  scatter.setAttribute("position", new THREE.Float32BufferAttribute(data, 3));
  const dust = new THREE.Points(
    scatter,
    new THREE.ShaderMaterial({
      ...transparent,
      uniforms: shared,
      vertexShader: `
      uniform float clock;
      varying float light;
      void main(){
        float id=position.y*31.7+position.z*7.;
        float t=clock*(.21+.07*sin(id));
        vec3 p=position+vec3(.12*sin(t+id),.18*cos(t*2.+id),.21*sin(t*3.));
        vec4 mv=modelViewMatrix*vec4(p,1.);
        light=.09+.68*pow(.5+.5*sin(id+clock*1.25),4.);
        light*=1.-smoothstep(2.35,3.2,length(p.xy));
        gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp(34./-mv.z*(1.+.54*cos(id)),1.5,6.);
      }
    `,
      fragmentShader: `
      uniform vec3 tint;
      varying float light;
      void main(){
        float d=distance(gl_PointCoord,vec2(.5))*2.;
        gl_FragColor=vec4(mix(tint,vec3(1.),.55),exp(-5.*d*d)*light);
      }
    `,
    }),
  );
  stage.add(dust);

  // Pool of reflected studio colour beneath the device; no second render pass.
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(7.5, 1.8),
    new THREE.ShaderMaterial({
      ...transparent,
      uniforms: shared,
      vertexShader: `
      varying vec2 p;
      void main(){
        p=uv*2.-1.;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
      fragmentShader: `
      varying vec2 p;
      uniform float clock;
      uniform vec3 tint;
      float bump(float x){return exp(-x*x);}
      void main(){
        float x=p.x, y=p.y;
        float offset=sin(clock*.9)*.063;
        float ripple=.91+.09*sin(y*49.+sin(x*14.+clock*.44));
        float a=bump((x+.28+offset)*9.)+.7*bump((x-.25-offset)*7.);
        float b=bump((x+.12-offset)*18.)+.31*bump((x-.17)*28.);
        vec3 glow=tint*.15*bump(x*2.9)*bump(y*2.8);
        glow+=tint*.38*a*bump(y*4.)*ripple;
        glow+=vec3(.86,.61,1.)*.22*b*bump(y*2.4)*ripple;
        glow+=tint*.23*bump(x*2.7)*bump(y*34.);
        float power=max(.001,max(glow.r,max(glow.g,glow.b)));
        gl_FragColor=vec4(glow/power,power);
      }`,
    }),
  );
  pool.position.set(
    0,
    variant === "orbit" ? -2.67 : variant === "installer" ? -2.29 : -2.69,
    -0.38,
  );
  scene.add(pool);
  return (t: number, progress: number) => {
    for (const [i, ring] of tracks.entries()) {
      const slope = variant === "orbit" ? 0.53 : 1.04;
      ring.rotation.order = "ZXY";
      ring.rotation.set(
        slope + 0.11 * Math.sin(t * 0.52 + i),
        0.21 * Math.sin(t * 0.48 + i * 2),
        (i ? -0.34 : 0.38) + Math.sin(t * 0.36 + i) * 0.15 + progress * 0.27,
      );
    }
    dust.rotation.z = t * 0.044 + progress * 0.57;
    pool.position.x = 0.13 * Math.sin(t * 0.58);
  };
}
