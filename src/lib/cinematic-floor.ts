import * as THREE from "three";
import type { CinematicSceneVariant } from "@/components/cinematic-scene";

/** A shallow charcoal sweep, in world space. Only the small patch beneath
 * the product is drawn. Its reflection rays intersect the moving bodies'
 * local planes, so no duplicated meshes or reflection render targets. */
export function addStudioFloor(
  scene: THREE.Scene,
  stage: THREE.Group,
  variant: CinematicSceneVariant,
  clock: THREE.IUniform<number>,
) {
  const count = variant === "orbit" ? 1 : 2;
  const bodies = Array.from({ length: count }, () => ({
    left: new THREE.Vector3(),
    right: new THREE.Vector3(),
    local: new THREE.Matrix4(),
    size: new THREE.Vector3(),
  }));
  const tiles = Array.from({ length: 7 }, () => new THREE.Vector3());
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(10.8, 8.5),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      defines: { BODY_COUNT: count, HAS_TILES: variant === "orbit" ? 1 : 0 },
      uniforms: {
        bodies: { value: bodies },
        tiles: { value: tiles },
        clock,
      },
      vertexShader: `
        varying vec3 world;
        varying vec4 clip;
        void main(){
          world=(modelMatrix*vec4(position,1.)).xyz;
          clip=projectionMatrix*viewMatrix*vec4(world,1.);
          gl_Position=clip;
        }`,
      fragmentShader: `
        struct Body {
          vec3 left;
          vec3 right;
          mat4 local;
          vec3 size;
        };
        uniform Body bodies[BODY_COUNT];
        #if HAS_TILES
          uniform vec3 tiles[7];
        #endif
        uniform float clock;
        varying vec3 world;
        varying vec4 clip;

        float gaussian(float x) {return exp(-x*x);}

        float shadow(Body body) {
          vec2 axis=body.right.xz-body.left.xz;
          float u=clamp(dot(world.xz-body.left.xz,axis)/max(.001,dot(axis,axis)),0.,1.);
          vec3 foot=mix(body.left,body.right,u);
          float gap=max(.0,foot.y-world.y);
          vec2 d=world.xz-foot.xz;
          // Wider penumbra as each end of the bottom rail lifts off the table.
          float core=gaussian(length(d)/(.19+gap*.78));
          float skirt=gaussian(length(d-vec2(.1,-.12))/(.56+gap*.66));
          return (1.-.84*core*exp(-gap*3.7))*(1.-.63*skirt*exp(-gap*1.6));
        }

        vec3 reflection(Body body,vec3 ray) {
          vec3 base=(body.local*vec4(world,1.)).xyz;
          vec3 dir=mat3(body.local)*ray;
          float dz=max(abs(dir.z),.001);
          float side=-sign(dir.z);
          float travel=(side*base.z-body.size.z)/dz;
          if(travel<=0.)return vec3(0.);
          vec2 hit=base.xy+dir.xy*travel;
          float height=travel*ray.y;
          float blur=.078+.49*height;
          bool file=body.size.x<1.;
          vec2 rim=abs(hit)-body.size.xy;
          float radius=file?.26:.4;
          vec2 q=rim+radius;
          float edge=length(max(q,0.))+min(max(q.x,q.y),0.)-radius;
          float plate=1.-smoothstep(-blur,blur,edge);
          float rail=gaussian((edge+.05)/blur);
          float corner=gaussian((rim.x+.14)/(.056+blur))*
              smoothstep(-blur,.10+blur,hit.y+body.size.y);
          float sheen=.64+.36*sin(hit.x*2.7+.9*sin(clock*.47)+.4);
          vec3 color=file?vec3(.11,.12,.15):vec3(.135,.044,.058);
          vec3 tint=file?vec3(.98,.97,1.):vec3(1.,.79,.72);
          vec3 light=color*(plate+.68*rail);
          light+=tint*corner*.19*sheen;
          // The softly diffused return from the lower screen and glass lip.
          if(side>0. && !file)
            light+=vec3(.048,.051,.081)*plate*gaussian((hit.y+1.6)/(.31+blur));
          float fresnel=1.-smoothstep(.46,.86,ray.y);
          return light*exp(-height*1.75)*fresnel*smoothstep(.04,.31,dz);
        }

        void main(){
          vec3 ray=normalize(world-cameraPosition);
          ray.y=-ray.y;
          float x=world.x,z=world.z;
          float falloff=(1.-smoothstep(2.4,4.55,abs(x)))*
            (1.-smoothstep(1.3,3.8,abs(z)))*
            (1.-smoothstep(.84,1.,abs(clip.y/clip.w)))*
            (1.-smoothstep(.77,1.,abs(clip.x/clip.w)));
          if(falloff<.001)discard;
          vec3 base=vec3(.032,.032,.048);
          base+=vec3(.076,.070,.069)*gaussian((x+1.5)/2.5)*gaussian((z+.77)/1.62);
          base+=vec3(.038,.037,.045)*gaussian((x-1.6)/1.3)*gaussian(z/1.94);
          vec3 reflected=vec3(0.);
          float visibility=1.;
          for(int i=0;i<BODY_COUNT;i++){
            visibility*=shadow(bodies[i]);
            reflected+=reflection(bodies[i],ray);
          }
          #if HAS_TILES
            for(int i=0;i<7;i++){
              float gap=max(0.,tiles[i].y-world.y-.4);
              vec2 d=world.xz-tiles[i].xz;
              float proximity=max(0.,1.-gap);
              visibility*=1.-.58*proximity*proximity*gaussian(length(d)/(.38+.55*gap));
            }
          #endif
          float grain=fract(52.982*fract(dot(world.xz,vec2(64.46,5.51))))-.5;
          vec3 result=(base+reflected+grain*.009)*visibility;
          gl_FragColor=vec4(result,.94*falloff);
        }`,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const level =
    variant === "phone" ? -2.43 : variant === "orbit" ? -2.57 : -2.08;
  return () => {
    let next = 0,
      tileCount = 0;
    let y = level;
    stage.updateWorldMatrix(true, false);
    for (const child of stage.children) {
      if (child.name === "tile" && tileCount < tiles.length) {
        child.updateWorldMatrix(false, false);
        const tile = tiles[tileCount++].setFromMatrixPosition(
          child.matrixWorld,
        );
        y = Math.min(y, tile.y - 0.46);
        continue;
      }
      if ((child.name !== "handset" && child.name !== "file") || next >= count)
        continue;
      child.updateWorldMatrix(false, false);
      const body = bodies[next++];
      const file = child.name === "file";
      const {
        x: hw,
        y: hh,
        z: depth,
      } = file
        ? body.size.set(0.96, 1.2825, 0.085)
        : body.size.set(1.13, 2.345, 0.13);
      const mat = child.matrixWorld;
      body.local.copy(mat).invert();
      const radius = file ? 0.285 : 0.418;
      body.left.set(-hw + radius * 0.67, -hh, 0).applyMatrix4(mat);
      body.right.set(hw - radius * 0.67, -hh, 0).applyMatrix4(mat);
      // Support point of the rounded rectangle in the down direction. A
      // tilted corner never dips through the surface as the bodies move.
      const m = mat.elements;
      const bottom =
        m[13] -
        (hw - radius) * Math.abs(m[1]) -
        (hh - radius) * Math.abs(m[5]) -
        radius * Math.hypot(m[1], m[5]) -
        depth * Math.abs(m[9]);
      y = Math.min(y, bottom - 0.015);
    }
    floor.position.y = y;
    floor.visible = next === count;
  };
}
