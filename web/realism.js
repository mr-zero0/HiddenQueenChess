/**
 * Realism layer: polished-board reflections, contact shadows under every piece, and the optional
 * photographic environment (HDRI) that real photo textures are lit by. See
 * REALISM_ASSETS.md for the downloadable assets this picks up from /static/textures/.
 */
import * as THREE from 'three';
import { Reflector } from '/static/vendor/objects/Reflector.js';

// Objects on this layer are drawn into the board's reflection (pieces, warriors, debris, lights).
// Keeping the castle hall out of it makes the mirror pass a fraction of a normal frame.
export const REFLECT_LAYER = 3;

export function enableReflection(obj) {
  obj.traverse((o) => {
    if (!o.userData?.noReflect) o.layers.enable(REFLECT_LAYER);
  });
}

/* ------------------------------------------------------------------------------------------------
 * Polished board. The reflection is added on top of the marble (a reflection is extra light, so
 * black areas add nothing), weighted by a dielectric Fresnel term: faint looking straight down,
 * stronger at grazing angles, the way real polished stone behaves. Sampled from a mip level of
 * the mirror image so it reads as a glossy, slightly soft reflection rather than a perfect mirror.
 * --------------------------------------------------------------------------------------------- */
const GlossyReflectionShader = {
  name: 'GlossyReflectionShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uStrength: { value: 0.32 },
    uBlur: { value: 1.6 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 world = modelMatrix * vec4(position, 1.0);
      vWorld = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
      #include <logdepthbuf_vertex>
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform float uBlur;
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      vec2 uv = vUv.xy / vUv.w;
      vec3 refl = texture2D(tDiffuse, uv, uBlur).rgb;
      float cosT = clamp(normalize(cameraPosition - vWorld).y, 0.0, 1.0);
      float fresnel = 0.04 + 0.96 * pow(1.0 - cosT, 5.0);
      gl_FragColor = vec4(refl * color * uStrength * (0.35 + 2.2 * fresnel), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

export class BoardReflection {
  constructor(renderer, scene, { size = 8.0, y = 0.0305 } = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.scale = 0.5;
    const geo = new THREE.PlaneGeometry(size, size);
    this.mirror = new Reflector(geo, {
      shader: GlossyReflectionShader,
      color: 0xffffff,
      textureWidth: 512,
      textureHeight: 512,
      clipBias: 0.002,
      multisample: 0,
      renderTargetOptions: { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter },
    });
    this.mirror.name = 'board-reflection';
    this.mirror.userData.noReflect = true;
    this.mirror.rotation.x = -Math.PI / 2;
    this.mirror.position.y = y;
    this.mirror.renderOrder = 1;
    const mat = this.mirror.material;
    mat.transparent = true;
    mat.blending = THREE.AdditiveBlending;
    mat.depthWrite = false;
    this.mirror.camera.layers.set(REFLECT_LAYER);
    // The mirror sees only fighters and pieces: no hall background, no clear colour haze
    const render = this.mirror.onBeforeRender;
    const clear = new THREE.Color();
    this.mirror.onBeforeRender = (r, s, camera, ...rest) => {
      const bg = s.background;
      const fog = s.fog;
      const alpha = r.getClearAlpha();
      r.getClearColor(clear);
      s.background = null;
      s.fog = null;
      r.setClearColor(0x000000, 1);
      render(r, s, camera, ...rest);
      r.setClearColor(clear, alpha);
      s.background = bg;
      s.fog = fog;
    };
    scene.add(this.mirror);
    this.enableLights();
  }

  // lights are filtered by camera layers too: the mirror must see them to light the pieces
  enableLights() {
    this.scene.traverse((o) => {
      if (o.isLight) o.layers.enable(REFLECT_LAYER);
    });
  }

  setResolution(drawW, drawH) {
    this._draw = [drawW, drawH];
    const f = this.scale * (this._duel ? 0.6 : 1);
    const w = Math.max(64, Math.round(drawW * f));
    const h = Math.max(64, Math.round(drawH * f));
    const rt = this.mirror.getRenderTarget();
    if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
  }

  // Fights already run the costly post pipeline and shake/blur the frame: a coarser mirror
  // there is invisible and buys the frame time back
  setDuel(on) {
    if (on === !!this._duel || !this._draw) return;
    this._duel = on;
    this.setResolution(...this._draw);
  }

  // Shader variants the mirror pass needs (no fog, mirror target, layer-3 lights) differ from
  // the main view's: compile them up front so a new piece's first reflection doesn't stall
  compileVariants(compile) {
    const r = this.renderer;
    const s = this.scene;
    const fog = s.fog;
    const prevTarget = r.getRenderTarget();
    s.fog = null;
    r.setRenderTarget(this.mirror.getRenderTarget());
    const done = compile(this.mirror.camera);
    r.setRenderTarget(prevTarget);
    s.fog = fog;
    return done;
  }

  set enabled(on) {
    this.mirror.visible = on;
  }

  get enabled() {
    return this.mirror.visible;
  }
}

/* ------------------------------------------------------------------------------------------------
 * Contact shadows: the soft, dark crease where a piece meets the board. The sun's shadow map is
 * too coarse for it and ambient light has no occlusion, so without it pieces look pasted on.
 * --------------------------------------------------------------------------------------------- */
let blobTexture = null;
let blobGeometry = null;
function getBlobTexture() {
  if (blobTexture) return blobTexture;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.45, 'rgba(0,0,0,0.85)');
  grad.addColorStop(0.7, 'rgba(0,0,0,0.32)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  blobTexture = new THREE.CanvasTexture(c);
  return blobTexture;
}

export function addContactShadow(obj, { sx = 0.8, sz = sx, opacity = 0.55, y = 0.002 } = {}) {
  blobGeometry ||= new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: getBlobTexture(), color: 0x000000, transparent: true, opacity, depthWrite: false,
  });
  mat.userData.role = 'contactShadow';
  const blob = new THREE.Mesh(blobGeometry, mat);
  blob.name = 'contact-shadow';
  blob.scale.set(sx, 1, sz);
  blob.position.y = y;
  blob.renderOrder = 2;
  blob.userData = { noReflect: true, loose: true, baseOpacity: opacity };
  blob.layers.disable(REFLECT_LAYER);
  obj.add(blob);
  obj.userData.contactShadow = blob;
  return blob;
}

/* ------------------------------------------------------------------------------------------------
 * Photographic environment lighting (HDRI), if one was installed (REALISM_ASSETS.md).
 * --------------------------------------------------------------------------------------------- */
export async function loadEnvironmentHDRI(renderer, scene) {
  let manifest;
  try {
    const res = await fetch('/static/textures/manifest.json');
    if (!res.ok) return false;
    manifest = await res.json();
  } catch {
    return false;
  }
  const file = manifest?.environment?.file;
  if (!file) return false;
  const url = `/static/textures/${file}`;
  const loader = file.toLowerCase().endsWith('.exr')
    ? new (await import('/static/vendor/loaders/EXRLoader.js')).EXRLoader()
    : new (await import('/static/vendor/loaders/RGBELoader.js')).RGBELoader();
  const hdr = await loader.loadAsync(url);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(hdr).texture;
  pmrem.dispose();
  hdr.dispose();
  const prev = scene.environment;
  scene.environment = env;
  scene.environmentIntensity = manifest.environment.intensity ?? 0.7;
  if (manifest.environment.rotation) scene.environmentRotation.y = manifest.environment.rotation;
  prev?.dispose?.();
  return true;
}
