/**
 * Medieval castle throne hall that surrounds the chessboard.
 *
 * Layout (1 unit = 1 board square, board centred at the origin):
 *   hall floor      y = -1.30, x in [-18, 18], z in [-21, 21], ceiling y = 16
 *   dais            two steps, 16x16 then 13x13, top at y = -0.80 (the board plinth sits on it)
 *   throne          far end (-Z), on a three-step platform against the far wall, carpet runner to the dais
 *   left wall (-X)  five tall pointed windows with moonlight shafts (god rays) and dust
 *   right wall (+X) crimson banners in the arcade bays; far wall: banners + throne bay
 *   torches         six sconces (two flank the throne, four on side-wall columns), 2 point lights
 *
 * Cost: walls/columns/arches/ceiling are one merged mesh; flames, glows, banners, banner trim,
 * motes and god rays are one draw call each. No shadow-casting lights.
 */
import * as THREE from 'three';
import { setRepeat, toMatte, variantOf } from './materials.js';

export const HALL_FLOOR_Y = -1.3;
export const DAIS_TOP_Y = -0.8;
const CEIL_Y = 16;
const HX = 18;
const HZ = 21;
const WALL_H = CEIL_Y - HALL_FLOOR_Y;
const TILE = 4.8; // world size of one stone texture tile (floor blocks ~1.6x1.2, wall courses ~0.6)
const FABRIC_TILE = 1.2;
const PANEL_D = 0.6; // arcade depth in front of the wall plane
const COLUMN_TOP = 15.5; // local height above the floor
const TORCH_COLOR = 0xff9a4a;
const TORCH_INTENSITY = 28;
const TORCH_DISTANCE = 18;
const FOCUS_DIM = 0.65;

const V3 = THREE.Vector3;

/* --------------------------------- helpers --------------------------------- */

function hash1(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function noise1(x) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash1(i) * (1 - u) + hash1(i + 1) * u;
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function scaleUV(geo, su, sv) {
  const uv = geo.attributes.uv;
  if (!uv) return geo;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  uv.needsUpdate = true;
  return geo;
}

// BoxGeometry (1 segment) face order: +x, -x, +y, -y, +z, -z; scale each face's UVs to world size / tile
function boxUV(geo, w, h, d, tile) {
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

function box(w, h, d, tile = TILE) {
  return boxUV(new THREE.BoxGeometry(w, h, d), w, h, d, tile);
}

// Flatten to non-indexed position/normal/uv (+ extra `a*` attributes) and apply a matrix.
// aShade is a per-piece albedo multiplier (recess backs darker than the arcade face, etc.).
function bake(geo, matrix, shade = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  geo.dispose();
  for (const name of Object.keys(g.attributes)) {
    if (!['position', 'normal', 'uv'].includes(name) && !name.startsWith('a')) g.deleteAttribute(name);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  g.setAttribute('aShade', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(shade), 1));
  if (matrix) g.applyMatrix4(matrix);
  g.clearGroups();
  return g;
}

function mergeGeometries(list) {
  const geos = list.filter(Boolean);
  const names = Object.keys(geos[0].attributes);
  let total = 0;
  for (const g of geos) total += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const size = geos[0].attributes[name].itemSize;
    const arr = new Float32Array(total * size);
    let off = 0;
    for (const g of geos) {
      const a = g.attributes[name];
      arr.set(a.array, off);
      off += a.count * size;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  for (const g of geos) g.dispose();
  out.computeBoundingSphere();
  return out;
}

function at(x, y, z, rx = 0, ry = 0, rz = 0) {
  return new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(1, 1, 1));
}

// Two-centred (pointed) arch from the left spring point to the right one. k = radius / span:
// 0.5 gives a round arch, 1.0 an equilateral gothic arch.
function archPoints(xl, xr, s, k, n = 10) {
  const w = xr - xl;
  const mid = (xl + xr) / 2;
  const r = Math.max(k * w, w / 2 + 1e-4);
  const c = r - w / 2;
  const th = Math.acos(c / r);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = Math.PI - th * (i / n);
    pts.push(new THREE.Vector2(mid + c + r * Math.cos(a), s + r * Math.sin(a)));
  }
  for (let i = 1; i <= n; i++) {
    const a = th * (1 - i / n);
    pts.push(new THREE.Vector2(mid - c + r * Math.cos(a), s + r * Math.sin(a)));
  }
  return pts;
}

function archApex(xl, xr, s, k) {
  const w = xr - xl;
  const r = Math.max(k * w, w / 2 + 1e-4);
  const c = r - w / 2;
  return s + Math.sqrt(r * r - c * c);
}

// Same arch centres, radius grown by `off` (negative shrinks): concentric outline for frames
function offsetArch(xl, xr, k, off) {
  const w = xr - xl;
  const r = Math.max(k * w, w / 2 + 1e-4);
  return { xl: xl - off, xr: xr + off, k: (r + off) / (w + 2 * off) };
}

// Closed window/door outline: vertical jambs from yb up to the spring s, then the arch
function pointedOutline(xl, xr, yb, s, k, n = 10) {
  const pts = [new THREE.Vector2(xl, yb)];
  for (const p of archPoints(xl, xr, s, k, n)) pts.push(p);
  pts.push(new THREE.Vector2(xr, yb));
  return pts;
}

function wallFrame(origin, normal) {
  const up = new V3(0, 1, 0);
  const n = normal.clone().normalize();
  const t = new V3().crossVectors(up, n).normalize();
  const m = new THREE.Matrix4().makeBasis(t, up, n).setPosition(origin);
  return { m, t, n, origin, toWorld: (x, y, z) => new V3(x, y, z).applyMatrix4(m) };
}

function canvasTexture(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/* --------------------------------- shaders --------------------------------- */

const GLSL_NOISE = /* glsl */ `
  float hh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hh(i), hh(i + vec2(1.0, 0.0)), u.x), mix(hh(i + vec2(0.0, 1.0)), hh(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) { float s = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
`;

const GLSL_FOG = /* glsl */ `
  float hallFog() {
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        return 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        return smoothstep(fogNear, fogFar, vFogDepth);
      #endif
    #else
      return 0.0;
    #endif
  }
`;

// Screen-aligned quads; all flames (or glows) of the hall in one geometry
const BILLBOARD_VERT = /* glsl */ `
  attribute vec2 aCorner;
  attribute vec2 aSize;
  attribute float aSeed;
  uniform float uPush;
  varying vec2 vUv;
  varying float vSeed;
  #include <fog_pars_vertex>
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    // pull towards the camera so the quad is not sliced by the wall/column it hangs on
    mvPosition.xyz += normalize(-mvPosition.xyz) * uPush;
    mvPosition.xy += aCorner * aSize;
    gl_Position = projectionMatrix * mvPosition;
    vUv = aCorner + vec2(0.5, 0.0);
    vSeed = aSeed;
    #include <fog_vertex>
  }
`;

const FLAME_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;
  varying float vSeed;
  #include <fog_pars_fragment>
  ${GLSL_NOISE}
  ${GLSL_FOG}
  void main() {
    float t = uTime;
    vec2 uv = vUv;
    float n = fbm(vec2(uv.x * 2.6 + vSeed * 7.0, uv.y * 2.3 - t * 2.7));
    float n2 = fbm(vec2(uv.x * 5.5 - vSeed * 3.0, uv.y * 4.5 - t * 4.3));
    float yy = clamp((uv.y - 0.03) / 0.92, 0.0, 1.0);
    float sway = (n - 0.5) * 0.34 * yy + sin(t * 3.1 + vSeed * 6.0) * 0.035 * yy;
    float x = abs(uv.x - 0.5 - sway);
    float w = 0.5 * pow(yy, 0.38) * pow(1.0 - yy, 0.85) * (0.75 + 0.55 * n2);
    float body = 1.0 - smoothstep(w * 0.45, w + 0.01, x);
    // ragged licks at the top
    body *= smoothstep(0.0, 0.18, n * 1.25 - yy * 0.62 + 0.22);
    float core = (1.0 - smoothstep(0.0, w * 0.55, x)) * (1.0 - smoothstep(0.08, 0.5, yy));
    vec3 col = mix(vec3(0.95, 0.22, 0.04), vec3(1.0, 0.58, 0.16), smoothstep(0.1, 0.8, body));
    col = mix(col, vec3(1.0, 0.9, 0.62), core);
    float flick = 0.85 + 0.15 * vnoise(vec2(t * 7.0, vSeed * 17.0));
    float fog = hallFog();
    gl_FragColor = vec4(col * 1.45 * flick * uIntensity * (1.0 - fog * 0.8), body);
    #include <colorspace_fragment>
  }
`;

const GLOW_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vSeed;
  #include <fog_pars_fragment>
  ${GLSL_NOISE}
  ${GLSL_FOG}
  void main() {
    float d = length(vec2(vUv.x - 0.5, vUv.y)) * 2.0;
    float g = exp(-d * d * 4.5) * (1.0 - smoothstep(0.6, 1.0, d));
    float flick = 0.8 + 0.2 * vnoise(vec2(uTime * 6.0 + vSeed * 13.0, vSeed));
    float fog = hallFog();
    gl_FragColor = vec4(uColor * g * flick * uIntensity * (1.0 - fog * 0.6), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const RAY_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  varying float vPhase;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = -mvPosition.xyz;
    vPhase = modelMatrix[3].x * 0.31 + modelMatrix[3].z * 0.53;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const RAY_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  varying float vPhase;
  #include <fog_pars_fragment>
  ${GLSL_NOISE}
  ${GLSL_FOG}
  void main() {
    float facing = abs(dot(normalize(vN), normalize(vV)));
    float edge = pow(facing, 2.2);
    // uv.y: 1 at the window, 0 on the floor
    float along = smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.93, vUv.y) * (0.45 + 0.55 * vUv.y);
    float streak = 0.6 + 0.4 * vnoise(vec2(vUv.x * 18.0 + sin(uTime * 0.11 + vPhase) * 1.5, vUv.y * 1.5 - uTime * 0.05));
    float pulse = 0.8 + 0.2 * sin(uTime * 0.35 + vPhase * 2.0);
    float fog = hallFog();
    gl_FragColor = vec4(uColor * edge * along * streak * pulse * uIntensity * (1.0 - fog * 0.5), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const POOL_VERT = /* glsl */ `
  varying vec2 vUv;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const POOL_FRAG = /* glsl */ `
  uniform float uIntensity;
  uniform vec3 uColor;
  varying vec2 vUv;
  #include <fog_pars_fragment>
  ${GLSL_FOG}
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float d = length(p);
    float g = (1.0 - smoothstep(0.2, 1.0, d)) * (0.75 + 0.25 * cos(p.x * 9.0) * cos(p.y * 5.0));
    float fog = hallFog();
    gl_FragColor = vec4(uColor * g * uIntensity * (1.0 - fog), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const MOTE_VERT = /* glsl */ `
  attribute float aSeed;
  attribute float aSize;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uViewH;
  varying vec3 vCol;
  varying float vTw;
  #include <fog_pars_vertex>
  void main() {
    vec3 p = position;
    float s = aSeed * 6.2831;
    p.x += sin(uTime * 0.11 + s) * 0.7 + sin(uTime * 0.37 + s * 2.0) * 0.12;
    p.y += sin(uTime * 0.07 + s * 1.3) * 0.45 + sin(uTime * 0.23 + s * 3.0) * 0.08;
    p.z += cos(uTime * 0.09 + s * 0.7) * 0.7;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float px = aSize * projectionMatrix[1][1] * uViewH * 0.5 / max(-mvPosition.z, 0.1);
    gl_PointSize = clamp(px, 1.0, 18.0);
    // sub-pixel motes fade instead of popping as 1 px dots
    vTw = (0.45 + 0.55 * sin(uTime * (0.7 + aSeed) + s * 3.0)) * clamp(px * px, 0.0, 1.0);
    vCol = aColor;
    #include <fog_vertex>
  }
`;

const MOTE_FRAG = /* glsl */ `
  uniform float uIntensity;
  varying vec3 vCol;
  varying float vTw;
  #include <fog_pars_fragment>
  ${GLSL_FOG}
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = pow(max(0.0, 1.0 - d), 2.0);
    float fog = hallFog();
    gl_FragColor = vec4(vCol * a * max(vTw, 0.0) * uIntensity * (1.0 - fog * 0.7), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function additiveShader({ vertexShader, fragmentShader, uniforms, toneMapped = true, side = THREE.FrontSide }) {
  const m = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, uniforms]),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: true,
    side,
  });
  m.toneMapped = toneMapped;
  return m;
}

/* --------------------------------- the hall -------------------------------- */

export class ThroneHall {
  constructor(scene, lib, { quality = 'high' } = {}) {
    this.scene = scene;
    this.lib = lib;
    this.quality = quality === 'low' ? 'low' : 'high';
    this.low = this.quality === 'low';
    this._group = new THREE.Group();
    this._group.name = 'ThroneHall';
    this._materials = [];
    this._textures = [];
    this._lights = [];
    this._focus = 0;
    this._time = 0;
    this._envScene = null;
    this._shared = { uTime: { value: 0 }, uSway: { value: 1 } };

    this._buildMaterials();
    this._buildFloorAndDais();
    this._buildWalls();
    this._buildThrone();
    this._buildTorches();
    this._buildBanners();
    this._buildWindowLight();
    this._buildAmbientOcclusion();
    this._buildMotes();

    scene.add(this._group);
    this.setFocus(0);
    this.setAtmosphere({ godRays: !this.low, ao: !this.low });
  }

  get group() {
    return this._group;
  }

  _own(mat) {
    this._materials.push(mat);
    for (const key of ['map', 'normalMap', 'roughnessMap', 'alphaMap']) {
      if (mat[key]) this._textures.push(mat[key]);
    }
    return mat;
  }

  _mesh(geo, mat, { receive = false, cast = false, name } = {}) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = receive;
    mesh.castShadow = cast;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    if (name) mesh.name = name;
    this._group.add(mesh);
    return mesh;
  }

  /* ------------------------------ materials ------------------------------ */

  _buildMaterials() {
    const lib = this.lib;
    const anchored = { offsetX: 0, offsetY: 0, repeat: 1 };

    // World-space shading: walls darken towards the ceiling (reads as height lost in gloom) and get
    // contact darkening where they meet the floor.
    this.wallMat = this._own(toMatte(variantOf(lib.wallStone, anchored)));
    this.wallMat.color.setRGB(0.74, 0.66, 0.58);
    this.wallMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aShade;\nvarying vec3 vHallPos;\nvarying float vShade;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHallPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvShade = aShade;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vHallPos;\nvarying float vShade;\n${GLSL_NOISE}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          float hallShade = mix(1.0, 0.2, smoothstep(6.0, ${CEIL_Y.toFixed(1)}, vHallPos.y));
          hallShade *= mix(0.5, 1.0, smoothstep(${HALL_FLOOR_Y.toFixed(2)}, ${(HALL_FLOOR_Y + 1.8).toFixed(2)}, vHallPos.y));
          float hallU = vHallPos.x + vHallPos.z;
          float hallGrime = 0.68 + 0.32 * fbm(vec2(hallU, vHallPos.y * 1.4) * 0.16);
          hallGrime *= 0.88 + 0.12 * vnoise(vec2(hallU * 1.7, vHallPos.y * 0.09));
          diffuseColor.rgb *= hallShade * hallGrime * vShade;`);
    };
    this.wallMat.customProgramCacheKey = () => 'hall-wall';

    this.floorMat = this._own(toMatte(variantOf(lib.floorStone, anchored)));
    this.floorMat.color.setRGB(0.8, 0.74, 0.68);
    this.floorMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHallPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHallPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vHallPos;\n${GLSL_NOISE}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec2 hallQ = abs(vHallPos.xz);
          float hallEdge = min(${HX.toFixed(1)} - hallQ.x, ${HZ.toFixed(1)} - hallQ.y);
          float hallF = mix(0.4, 1.0, smoothstep(0.0, 2.8, hallEdge));
          // the board sits in a pool of light; the hall floor falls off into torch-lit gloom
          hallF *= mix(0.3, 1.0, 1.0 - smoothstep(6.5, 18.0, length(vHallPos.xz)));
          hallF *= 0.66 + 0.34 * fbm(vHallPos.xz * 0.11 + 3.7);
          diffuseColor.rgb *= hallF;`);
    };
    this.floorMat.customProgramCacheKey = () => 'hall-floor';

    this.daisTopMat = this._own(toMatte(variantOf(lib.floorStone, { offsetX: 0.37, offsetY: 0.61, repeat: 1 })));
    this.daisTopMat.color.setRGB(0.8, 0.75, 0.7);
    this.trimMarble = this._own(variantOf(lib.frameMarble, anchored));
    this.gold = this._own(variantOf(lib.gold, anchored));
    this.velvet = this._own(toMatte(variantOf(lib.bannerFabric, anchored)));
    this.velvet.side = THREE.FrontSide;
    this.velvet.color.setRGB(0.78, 0.5, 0.5);
    this.iron = this._own(new THREE.MeshStandardMaterial({ color: 0x24201c, metalness: 0.85, roughness: 0.5 }));
    this.wood = this._own(new THREE.MeshLambertMaterial({ color: 0x33231a }));
  }

  /* --------------------------- floor, dais, carpet --------------------------- */

  _buildFloorAndDais() {
    const F = HALL_FLOOR_Y;
    const floorGeo = new THREE.PlaneGeometry(2 * HX, 2 * HZ, 1, 1);
    scaleUV(floorGeo, (2 * HX) / TILE, (2 * HZ) / TILE);
    floorGeo.rotateX(-Math.PI / 2);
    floorGeo.translate(0, F, 0);
    this._mesh(floorGeo, this.floorMat, { receive: true, name: 'hall-floor' });

    // Two-step dais: stone treads, dark marble risers
    const tiers = [
      { half: 8, y0: F, y1: (F + DAIS_TOP_Y) / 2 },
      { half: 6.5, y0: (F + DAIS_TOP_Y) / 2, y1: DAIS_TOP_Y },
    ];
    for (const tr of tiers) {
      const s = tr.half * 2;
      const h = tr.y1 - tr.y0;
      const g = box(s, h, s);
      g.translate(0, (tr.y0 + tr.y1) / 2, 0);
      const mats = [this.trimMarble, this.trimMarble, this.daisTopMat, this.trimMarble, this.trimMarble, this.trimMarble];
      this._mesh(g, mats, { receive: true, name: 'hall-dais' });
    }

    // Gold inlay square on the dais top, outside the board plinth footprint
    const inlay = [];
    const ih = 6.05;
    const iw = 0.12;
    const iy = DAIS_TOP_Y + 0.003;
    for (const sgn of [-1, 1]) {
      inlay.push(bake(box(2 * ih + iw, 0.006, iw, 1), at(0, iy, sgn * ih)));
      inlay.push(bake(box(iw, 0.006, 2 * ih - iw, 1), at(sgn * ih, iy, 0)));
    }
    // corner rosettes
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        inlay.push(bake(new THREE.CylinderGeometry(0.28, 0.28, 0.008, 20), at(sx * ih, iy + 0.001, sz * ih)));
      }
    }
    this._mesh(mergeGeometries(inlay), this.gold, { receive: true, name: 'hall-dais-inlay' });

    // Carpet runner from the dais to the throne platform (z -8 .. -14.4), then up the steps
    const carpet = [];
    const trims = [];
    const cw = 3.0;
    const runs = [
      { z0: -14.4, z1: -8, y: F },
      { z0: -15.6, z1: -14.4, y: F + 0.3 },
      { z0: -16.8, z1: -15.6, y: F + 0.6 },
    ];
    for (const r of runs) {
      const len = r.z1 - r.z0;
      carpet.push(bake(box(cw, 0.03, len, FABRIC_TILE), at(0, r.y + 0.015, (r.z0 + r.z1) / 2)));
      for (const sx of [-1, 1]) {
        trims.push(bake(box(0.1, 0.036, len, 1), at(sx * (cw / 2 + 0.05), r.y + 0.018, (r.z0 + r.z1) / 2)));
      }
    }
    this._mesh(mergeGeometries(carpet), this.velvet, { receive: true, name: 'hall-carpet' });
    this._mesh(mergeGeometries(trims), this.gold, { receive: true, name: 'hall-carpet-trim' });
  }

  /* ------------------------------ walls & arcade ------------------------------ */

  _buildWalls() {
    const F = HALL_FLOOR_Y;
    const stone = [];
    const glassGeos = [];
    this._windows = [];
    this._torchMounts = [];
    const colSegs = this.low ? 10 : 16;

    const columnProfile = [
      [0, 0], [0.86, 0], [0.86, 0.34], [0.78, 0.4], [0.74, 0.52], [0.64, 0.62], [0.52, 0.7],
      [0.47, COLUMN_TOP - 1.15], [0.53, COLUMN_TOP - 1.1], [0.53, COLUMN_TOP - 1.0], [0.49, COLUMN_TOP - 0.95],
      [0.62, COLUMN_TOP - 0.62], [0.78, COLUMN_TOP - 0.3], [0.84, COLUMN_TOP - 0.26], [0.84, COLUMN_TOP], [0, COLUMN_TOP],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const columnGeo = () => scaleUV(new THREE.LatheGeometry(columnProfile, colSegs), (2 * Math.PI * 0.5) / TILE, COLUMN_TOP / TILE);

    const uniformBays = (L) => {
      const b = [];
      for (let x = 0; x < L - 1e-3; x += 6) b.push([x, x + 6]);
      return b;
    };

    const walls = [
      { key: 'left', origin: new V3(-HX, F, HZ), n: new V3(1, 0, 0), L: 2 * HZ, ends: true },
      { key: 'right', origin: new V3(HX, F, -HZ), n: new V3(-1, 0, 0), L: 2 * HZ, ends: true },
      { key: 'far', origin: new V3(-HX, F, -HZ), n: new V3(0, 0, 1), L: 2 * HX, ends: false,
        bays: [[0, 6], [6, 12], [12, 24], [24, 30], [30, 36]] },
      { key: 'back', origin: new V3(HX, F, HZ), n: new V3(0, 0, -1), L: 2 * HX, ends: false },
    ];
    this._wallFrames = {};

    for (const w of walls) {
      const fr = wallFrame(w.origin, w.n);
      this._wallFrames[w.key] = fr;
      const bays = w.bays ?? uniformBays(w.L);

      // back plane of the recesses
      const plane = scaleUV(new THREE.PlaneGeometry(w.L, WALL_H), w.L / TILE, WALL_H / TILE);
      plane.translate(w.L / 2, WALL_H / 2, 0);
      stone.push(bake(plane, fr.m, 0.62));

      // arcade panels: one U-shaped extrusion per bay leaves a pointed-arch recess
      const m = 0.9;
      for (const [x0, x1] of bays) {
        const central = x1 - x0 > 6.5;
        const s = central ? 8.2 : 9.4;
        const k = central ? 0.74 : 0.86;
        const pts = [new THREE.Vector2(x0, 0), new THREE.Vector2(x0 + m, 0)];
        for (const p of archPoints(x0 + m, x1 - m, s, k, central ? 16 : 10)) pts.push(p);
        pts.push(new THREE.Vector2(x1 - m, 0), new THREE.Vector2(x1, 0), new THREE.Vector2(x1, WALL_H), new THREE.Vector2(x0, WALL_H));
        const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: PANEL_D, bevelEnabled: false, curveSegments: 1 });
        scaleUV(g, 1 / TILE, 1 / TILE);
        stone.push(bake(g, fr.m));
        // projecting archivolt moulding around the arch: catches light, reads the arch from afar
        const o = offsetArch(x0 + m, x1 - m, k, 0.34);
        const ringPts = archPoints(o.xl, o.xr, s, o.k, central ? 16 : 10);
        const inner = archPoints(x0 + m, x1 - m, s, k, central ? 16 : 10).reverse();
        const ring = new THREE.ExtrudeGeometry(new THREE.Shape(ringPts.concat(inner)), { depth: 0.14, bevelEnabled: false, curveSegments: 1 });
        scaleUV(ring, 1 / TILE, 1 / TILE);
        ring.translate(0, 0, PANEL_D);
        stone.push(bake(ring, fr.m, 1.15));
      }

      // engaged columns on the bay boundaries
      const bounds = new Set();
      for (const [x0, x1] of bays) {
        bounds.add(x0);
        bounds.add(x1);
      }
      for (const bx of bounds) {
        if (!w.ends && (bx < 1e-3 || bx > w.L - 1e-3)) continue;
        const local = new THREE.Matrix4().makeTranslation(bx, 0, PANEL_D);
        stone.push(bake(columnGeo(), fr.m.clone().multiply(local)));
      }

      // cornice above the capitals
      const cornice = box(w.L, 0.55, 0.55);
      cornice.translate(w.L / 2, COLUMN_TOP + 0.275, PANEL_D + 0.2);
      stone.push(bake(cornice, fr.m));
      // plinth course along the foot of the recess walls
      const plinth = box(w.L, 0.42, 0.16);
      plinth.translate(w.L / 2, 0.21, 0.08);
      stone.push(bake(plinth, fr.m, 0.8));

      if (w.key === 'left') {
        for (const [x0, x1] of bays) {
          const cx = (x0 + x1) / 2;
          const worldZ = fr.toWorld(cx, 0, 0).z;
          if (Math.abs(worldZ) > 13) continue;
          this._addWindow(fr, cx, stone, glassGeos);
        }
      }
      // torch mounts on column fronts
      const mountAt = (bx, h) => {
        const p = fr.toWorld(bx, h, PANEL_D + 0.53);
        this._torchMounts.push({ pos: p, n: fr.n.clone(), wall: w.key, bx });
      };
      if (w.key === 'far') {
        mountAt(12, 5.8);
        mountAt(24, 5.8);
      } else if (w.key === 'left' || w.key === 'right') {
        for (const bx of bounds) {
          const z = fr.toWorld(bx, 0, 0).z;
          if (Math.abs(Math.abs(z) - 9) < 0.01) mountAt(bx, 5.6);
        }
      }
    }

    // ceiling + timber beams (beams are wood, ceiling shares the wall material and its gloom ramp)
    const ceil = scaleUV(new THREE.PlaneGeometry(2 * HX, 2 * HZ), (2 * HX) / TILE, (2 * HZ) / TILE);
    ceil.rotateX(Math.PI / 2);
    ceil.translate(0, CEIL_Y, 0);
    stone.push(bake(ceil, null, 0.6));

    this._mesh(mergeGeometries(stone), this.wallMat, { receive: true, name: 'hall-walls' });

    const beams = [];
    for (let z = -HZ + 3; z <= HZ - 3 + 1e-3; z += 6) {
      beams.push(bake(box(2 * HX, 0.6, 0.5, 2), at(0, CEIL_Y - 0.3, z)));
    }
    beams.push(bake(box(0.5, 0.5, 2 * HZ, 2), at(-6, CEIL_Y - 0.85, 0)));
    beams.push(bake(box(0.5, 0.5, 2 * HZ, 2), at(6, CEIL_Y - 0.85, 0)));
    this._mesh(mergeGeometries(beams), this.wood, { name: 'hall-beams' });

    // window glass: leaded panes lit by the moon
    const glassTex = canvasTexture(128, 320, (ctx, W, H) => {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#e9f1ff');
      g.addColorStop(0.45, '#b9cdf0');
      g.addColorStop(1, '#7d95c4');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      // slightly uneven glass
      const rnd = mulberry(99);
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '60,80,120'},${0.05 + rnd() * 0.08})`;
        ctx.fillRect(rnd() * W, rnd() * H, 10 + rnd() * 14, 10 + rnd() * 14);
      }
      ctx.strokeStyle = 'rgba(16,18,24,0.95)';
      ctx.lineWidth = 2.2;
      const step = 18;
      for (let i = -H; i < W + H; i += step) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + H * 0.55, H);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i - H * 0.55, H);
        ctx.stroke();
      }
      ctx.lineWidth = 5;
      for (const y of [H * 0.32, H * 0.66]) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
    });
    this._textures.push(glassTex);
    this.glassMat = this._own(new THREE.MeshBasicMaterial({ map: glassTex, color: new THREE.Color(1.05, 1.2, 1.5) }));
    this._glassBase = this.glassMat.color.clone();
    this._mesh(mergeGeometries(glassGeos), this.glassMat, { name: 'hall-windows' });
  }

  _addWindow(fr, cx, stone, glassGeos) {
    const ww = 2.3;
    const xl = cx - ww / 2;
    const xr = cx + ww / 2;
    const yb = 5.6;
    const s = 9.2;
    const k = 0.8;
    const apex = archApex(xl, xr, s, k);

    const glass = new THREE.ShapeGeometry(new THREE.Shape(pointedOutline(xl, xr, yb, s, k, 12)));
    const uv = glass.attributes.uv;
    const pos = glass.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) - xl) / ww, (pos.getY(i) - yb) / (apex - yb));
    glass.translate(0, 0, 0.03);
    glassGeos.push(bake(glass, fr.m));

    // stone reveal around the glass + mullion + sill
    const fw = 0.28;
    const o = offsetArch(xl, xr, k, fw);
    const outer = new THREE.Shape(pointedOutline(o.xl, o.xr, yb - fw, s, o.k, 12));
    outer.holes.push(new THREE.Path(pointedOutline(xl, xr, yb, s, k, 12)));
    const frame = new THREE.ExtrudeGeometry(outer, { depth: 0.42, bevelEnabled: false, curveSegments: 1 });
    scaleUV(frame, 1 / TILE, 1 / TILE);
    stone.push(bake(frame, fr.m));
    const mull = box(0.12, s + 0.9 - yb, 0.16);
    mull.translate(cx, (yb + s + 0.9) / 2, 0.1);
    stone.push(bake(mull, fr.m));
    const sill = box(ww + 1.0, 0.16, 0.55);
    sill.translate(cx, yb - fw - 0.08, 0.27);
    stone.push(bake(sill, fr.m));

    const center = fr.toWorld(cx, (yb + apex) / 2, 0.05);
    this._windows.push({ center, n: fr.n.clone(), t: fr.t.clone(), height: apex - yb, width: ww });
  }

  /* --------------------------------- throne --------------------------------- */

  _buildThrone() {
    const F = HALL_FLOOR_Y;
    // three-step platform against the far wall, inside the central arch
    const steps = [
      { w: 10, front: -14.4 },
      { w: 8.2, front: -15.6 },
      { w: 6.6, front: -16.8 },
    ];
    steps.forEach((st, i) => {
      const d = st.front + HZ;
      const g = box(st.w, 0.3, d);
      g.translate(0, F + 0.15 + 0.3 * i, (st.front - HZ) / 2);
      const mats = [this.trimMarble, this.trimMarble, this.daisTopMat, this.trimMarble, this.trimMarble, this.trimMarble];
      this._mesh(g, mats, { receive: true, name: 'hall-throne-step' });
    });

    const base = new THREE.Matrix4().makeTranslation(0, F + 0.9, -18.6);
    const T = (g, x, y, z, rx = 0, ry = 0, rz = 0) => bake(g, base.clone().multiply(at(x, y, z, rx, ry, rz)));
    const stoneParts = [];
    const goldParts = [];
    const velvetParts = [];

    stoneParts.push(T(box(2.8, 0.85, 2.2, 2), 0, 0.425, 0));
    // pointed high back
    const bxl = -1.4;
    const bxr = 1.4;
    const bs = 3.4;
    const bk = 0.9;
    const backTop = archApex(bxl, bxr, bs, bk);
    const backShape = new THREE.Shape(pointedOutline(bxl, bxr, 0, bs, bk, 14));
    const back = new THREE.ExtrudeGeometry(backShape, { depth: 0.45, bevelEnabled: false, curveSegments: 1 });
    scaleUV(back, 0.4, 0.4);
    stoneParts.push(T(back, 0, 0.85, -1.1));
    // arms
    for (const sx of [-1, 1]) {
      stoneParts.push(T(box(0.36, 0.7, 2.0, 2), sx * 1.22, 1.2, 0.05));
      goldParts.push(T(box(0.44, 0.07, 2.1, 1), sx * 1.22, 1.585, 0.05));
      goldParts.push(T(new THREE.SphereGeometry(0.15, 16, 12), sx * 1.22, 1.66, 1.1));
      goldParts.push(T(new THREE.CylinderGeometry(0.06, 0.09, 0.5, 12), sx * 1.22, 1.3, 1.08));
    }
    // gold band around the seat block
    goldParts.push(T(box(2.86, 0.08, 2.26, 1), 0, 0.78, 0));
    goldParts.push(T(box(2.86, 0.08, 2.26, 1), 0, 0.06, 0));
    // gold trim ring on the back's front face
    const o1 = offsetArch(bxl, bxr, bk, -0.06);
    const o2 = offsetArch(bxl, bxr, bk, -0.2);
    const ring = new THREE.Shape(pointedOutline(o1.xl, o1.xr, 0.06, bs, o1.k, 14));
    ring.holes.push(new THREE.Path(pointedOutline(o2.xl, o2.xr, 0.2, bs, o2.k, 14)));
    goldParts.push(T(new THREE.ExtrudeGeometry(ring, { depth: 0.05, bevelEnabled: false, curveSegments: 1 }), 0, 0.85, -0.65));
    // velvet: seat and back cushions
    velvetParts.push(T(box(2.0, 0.2, 1.85, FABRIC_TILE), 0, 0.95, 0.1));
    const o3 = offsetArch(bxl, bxr, bk, -0.3);
    const cushion = new THREE.ExtrudeGeometry(new THREE.Shape(pointedOutline(o3.xl, o3.xr, 0.35, bs, o3.k, 14)),
      { depth: 0.12, bevelEnabled: false, curveSegments: 1 });
    scaleUV(cushion, 1 / FABRIC_TILE, 1 / FABRIC_TILE);
    velvetParts.push(T(cushion, 0, 0.85, -0.65));
    // finials
    const finial = (x, y, z, r) => {
      goldParts.push(T(new THREE.SphereGeometry(r, 16, 12), x, y, z));
      goldParts.push(T(new THREE.ConeGeometry(r * 0.55, r * 2.4, 12), x, y + r * 1.7, z));
    };
    finial(0, 0.85 + backTop + 0.12, -0.875, 0.17);
    finial(-1.4, 0.85 + bs + 0.1, -0.875, 0.13);
    finial(1.4, 0.85 + bs + 0.1, -0.875, 0.13);
    // crown emblem on the back cushion
    const cy = 0.85 + 3.55;
    goldParts.push(T(new THREE.CylinderGeometry(0.3, 0.26, 0.2, 20, 1, true), 0, cy, -0.26));
    goldParts.push(T(new THREE.TorusGeometry(0.28, 0.035, 8, 24), 0, cy - 0.1, -0.26, Math.PI / 2));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const px = Math.cos(a) * 0.29;
      const pz = Math.sin(a) * 0.29 - 0.26;
      goldParts.push(T(new THREE.ConeGeometry(0.06, 0.24, 8), px, cy + 0.2, pz));
      goldParts.push(T(new THREE.SphereGeometry(0.045, 8, 6), px, cy + 0.34, pz));
    }

    this._mesh(mergeGeometries(stoneParts), this.trimMarble, { receive: true, cast: false, name: 'hall-throne' });
    this._mesh(mergeGeometries(goldParts), this.gold, { receive: true, name: 'hall-throne-gold' });
    this._mesh(mergeGeometries(velvetParts), this.velvet, { receive: true, name: 'hall-throne-velvet' });
  }

  /* --------------------------------- torches --------------------------------- */

  _buildTorches() {
    const ironParts = [];
    const goldParts = [];
    const woodParts = [];
    const up = new V3(0, 1, 0);
    const flames = [];
    this._torches = [];

    for (const [i, mnt] of this._torchMounts.entries()) {
      const n = mnt.n;
      const t = new V3().crossVectors(up, n).normalize();
      const frame = new THREE.Matrix4().makeBasis(t, up, n).setPosition(mnt.pos);
      const L = (g, x, y, z, rx = 0, ry = 0, rz = 0) => bake(g, frame.clone().multiply(at(x, y, z, rx, ry, rz)));
      ironParts.push(L(box(0.34, 0.72, 0.06, 1), 0, 0, 0.03));
      goldParts.push(L(box(0.4, 0.06, 0.08, 1), 0, 0.33, 0.03));
      goldParts.push(L(box(0.4, 0.06, 0.08, 1), 0, -0.33, 0.03));
      // bracket: diagonal strut from the plate up to the cup, plus a level brace under the rim
      const rod = (a, b, r) => {
        const pa = new V3(...a);
        const pb = new V3(...b);
        const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), pb.clone().sub(pa).normalize());
        const local = new THREE.Matrix4().compose(pa.clone().add(pb).multiplyScalar(0.5), q, new V3(1, 1, 1));
        return bake(new THREE.CylinderGeometry(r, r, pa.distanceTo(pb), 8), frame.clone().multiply(local));
      };
      ironParts.push(rod([0, -0.24, 0.05], [0, 0.1, 0.42], 0.032));
      ironParts.push(rod([0, 0.3, 0.05], [0, 0.29, 0.31], 0.026));
      // cup
      const cupProfile = [[0.0, -0.12], [0.05, -0.12], [0.09, -0.05], [0.15, 0.08], [0.17, 0.1], [0.14, 0.1], [0.07, -0.02], [0, -0.02]]
        .map(([r, y]) => new THREE.Vector2(r, y));
      ironParts.push(L(new THREE.LatheGeometry(cupProfile, 14), 0, 0.2, 0.45));
      goldParts.push(L(new THREE.TorusGeometry(0.16, 0.022, 6, 18), 0, 0.29, 0.45, Math.PI / 2));
      // torch: wooden shaft + pitch-wrapped head
      woodParts.push(L(new THREE.CylinderGeometry(0.045, 0.035, 0.62, 8), 0, 0.42, 0.47, 0.08));
      ironParts.push(L(new THREE.CylinderGeometry(0.075, 0.06, 0.16, 10), 0, 0.74, 0.5, 0.08));
      const flameBase = new V3(0, 0.8, 0.505).applyMatrix4(frame);
      flames.push({ pos: flameBase, seed: hash1(i * 7.3 + 1) });
      this._torches.push({ flame: flameBase, n: n.clone(), wall: mnt.wall });
    }
    this._mesh(mergeGeometries(ironParts), this.iron, { name: 'hall-sconces' });
    this._mesh(mergeGeometries(goldParts), this.gold, { name: 'hall-sconce-gold' });
    this._mesh(mergeGeometries(woodParts), this.wood, { name: 'hall-torch-wood' });

    // flame + glow billboards: one draw call each
    const quads = (size, yLo) => {
      const pos = [];
      const corner = [];
      const sizes = [];
      const seeds = [];
      const idx = [];
      flames.forEach((f, i) => {
        const c = [[-0.5, yLo], [0.5, yLo], [0.5, yLo + 1], [-0.5, yLo + 1]];
        for (const [cx, cy] of c) {
          pos.push(f.pos.x, f.pos.y, f.pos.z);
          corner.push(cx, cy);
          sizes.push(size[0], size[1]);
          seeds.push(f.seed);
        }
        const b = i * 4;
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
      g.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 2));
      g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
      g.setIndex(idx);
      return g;
    };
    this.flameMat = this._own(additiveShader({
      vertexShader: BILLBOARD_VERT,
      fragmentShader: FLAME_FRAG,
      uniforms: { uTime: this._shared.uTime, uIntensity: { value: 1 }, uPush: { value: 0.12 } },
      toneMapped: false,
    }));
    this.flameMat.uniforms.uTime = this._shared.uTime;
    const flameMesh = this._mesh(quads([0.42, 0.95], 0), this.flameMat, { name: 'hall-flames' });
    flameMesh.frustumCulled = false;
    flameMesh.renderOrder = 3;

    this.glowMat = this._own(additiveShader({
      vertexShader: BILLBOARD_VERT,
      fragmentShader: GLOW_FRAG,
      uniforms: { uTime: this._shared.uTime, uIntensity: { value: 1 }, uPush: { value: 0.9 }, uColor: { value: new THREE.Color(0.95, 0.42, 0.13) } },
    }));
    this.glowMat.uniforms.uTime = this._shared.uTime;
    const glowGeo = quads([2.6, 2.6], -0.5);
    // centre the halo on the flame body
    const gp = glowGeo.attributes.position;
    for (let i = 0; i < gp.count; i++) gp.setY(i, gp.getY(i) + 0.3);
    const glowMesh = this._mesh(glowGeo, this.glowMat, { name: 'hall-torch-glow' });
    glowMesh.frustumCulled = false;
    glowMesh.renderOrder = 2;

    // point lights: only the throne pair. Every point light is shaded per pixel on every lit
    // surface, so the side-wall sconces glow through their flame/halo sprites alone.
    const lit = this._torches.filter((t) => t.wall === 'far');
    lit.forEach((t, i) => {
      const light = new THREE.PointLight(TORCH_COLOR, TORCH_INTENSITY, TORCH_DISTANCE, 2);
      const p = t.flame.clone().addScaledVector(t.n, 0.9).add(new V3(0, 0.35, 0));
      light.position.copy(p);
      light.castShadow = false;
      light.userData.base = p.clone();
      light.userData.seed = i * 11.7 + 3.1;
      this._group.add(light);
      this._lights.push(light);
    });
  }

  /* --------------------------------- banners --------------------------------- */

  _buildBanners() {
    const segX = this.low ? 4 : 6;
    const segY = this.low ? 8 : 12;
    const CW = 256;
    const CH = 800;
    // swallowtail outline in canvas space (y down)
    const outline = (ctx, inset) => {
      const tail = CH * 0.9;
      ctx.beginPath();
      ctx.moveTo(inset, inset);
      ctx.lineTo(CW - inset, inset);
      ctx.lineTo(CW - inset, CH - inset * 1.6);
      ctx.lineTo(CW / 2, tail - inset * 1.2);
      ctx.lineTo(inset, CH - inset * 1.6);
      ctx.closePath();
    };
    const alphaTex = canvasTexture(CW, CH, (ctx) => {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, CW, CH);
      ctx.fillStyle = '#fff';
      outline(ctx, 0);
      ctx.fill();
    }, false);
    const goldGrad = (ctx, y0, y1) => {
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, '#f6dc8e');
      g.addColorStop(0.5, '#c8973e');
      g.addColorStop(1, '#8a6226');
      return g;
    };
    const trimTex = canvasTexture(CW, CH, (ctx) => {
      ctx.clearRect(0, 0, CW, CH);
      ctx.strokeStyle = goldGrad(ctx, 0, CH);
      ctx.lineJoin = 'miter';
      ctx.lineWidth = 9;
      outline(ctx, 10);
      ctx.stroke();
      ctx.lineWidth = 3;
      outline(ctx, 24);
      ctx.stroke();
      // top band
      ctx.fillStyle = goldGrad(ctx, 40, 70);
      ctx.fillRect(10, 44, CW - 20, 14);
      // crown
      const cx = CW / 2;
      const cy = 250;
      ctx.fillStyle = goldGrad(ctx, cy - 80, cy + 60);
      ctx.beginPath();
      ctx.moveTo(cx - 70, cy + 40);
      ctx.lineTo(cx - 80, cy - 40);
      ctx.lineTo(cx - 40, cy);
      ctx.lineTo(cx, cy - 70);
      ctx.lineTo(cx + 40, cy);
      ctx.lineTo(cx + 80, cy - 40);
      ctx.lineTo(cx + 70, cy + 40);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(cx - 74, cy + 48, 148, 18);
      for (const [px, py, r] of [[cx - 80, cy - 48, 11], [cx, cy - 80, 13], [cx + 80, cy - 48, 11]]) {
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // queen's cross-orb beneath the crown
      ctx.beginPath();
      ctx.arc(cx, cy + 150, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(cx - 7, cy + 84, 14, 40);
      ctx.fillRect(cx - 22, cy + 96, 44, 12);
      // fleurs along the lower field
      ctx.font = 'bold 54px serif';
      ctx.textAlign = 'center';
      ctx.fillText('\u269C', cx, 560);
    });
    this._textures.push(alphaTex, trimTex);

    const sway = (sh) => {
      sh.uniforms.uTime = this._shared.uTime;
      sh.uniforms.uSway = this._shared.uSway;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 aBan;
          uniform float uTime;
          uniform float uSway;`)
        .replace('#include <beginnormal_vertex>', `
          vec3 objectNormal = vec3(normal);
          vec3 banT = normalize(cross(vec3(0.0, 1.0, 0.0), objectNormal));
          float banS = clamp(-aBan.y / aBan.z, 0.0, 1.0);
          float banW = banS * banS;
          float banA1 = uTime * 0.8 + aBan.w + aBan.y * 0.55;
          float banA2 = uTime * 1.9 + aBan.w * 1.7 + aBan.x * 1.3 + aBan.y * 0.9;
          float banD = (sin(banA1) * 0.13 + sin(banA2) * 0.03) * uSway;
          float banDisp = banD * banW;
          float banDy = (cos(banA1) * 0.13 * 0.55 + cos(banA2) * 0.03 * 0.9) * uSway * banW + banD * 2.0 * banS * (-1.0 / aBan.z);
          float banDx = cos(banA2) * 0.03 * 1.3 * uSway * banW;
          objectNormal = normalize(objectNormal - banDx * banT - banDy * vec3(0.0, 1.0, 0.0));
          #ifdef USE_TANGENT
            vec3 objectTangent = vec3(tangent.xyz);
          #endif`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed += normal * banDisp;`);
    };

    this.bannerMat = this._own(toMatte(variantOf(this.lib.bannerFabric, { offsetX: 0, offsetY: 0, repeat: 1 })));
    setRepeat(this.bannerMat, 2, 6);
    this.bannerMat.alphaMap = alphaTex;
    this.bannerMat.alphaTest = 0.5;
    this.bannerMat.side = THREE.DoubleSide;
    this.bannerMat.onBeforeCompile = sway;
    this.bannerMat.customProgramCacheKey = () => 'hall-banner';

    this.bannerTrimMat = this._own(new THREE.MeshStandardMaterial({
      map: trimTex, color: 0xffffff, metalness: 0.75, roughness: 0.38, alphaTest: 0.5,
    }));
    this._textures.push(trimTex);
    this.bannerTrimMat.onBeforeCompile = sway;
    this.bannerTrimMat.customProgramCacheKey = () => 'hall-banner';

    const cloth = [];
    const trim = [];
    const rods = [];
    const up = new V3(0, 1, 0);
    let phase = 0;
    const addBanner = (top, n, width, length) => {
      const t = new V3().crossVectors(up, n).normalize();
      const frame = new THREE.Matrix4().makeBasis(t, up, n).setPosition(top);
      for (const [list, off] of [[cloth, 0], [trim, 0.012]]) {
        const g = new THREE.PlaneGeometry(width, length, segX, segY);
        g.translate(0, -length / 2, off);
        const p = g.attributes.position;
        const ban = new Float32Array(p.count * 4);
        for (let i = 0; i < p.count; i++) {
          ban[i * 4] = p.getX(i);
          ban[i * 4 + 1] = p.getY(i);
          ban[i * 4 + 2] = length;
          ban[i * 4 + 3] = phase;
        }
        g.setAttribute('aBan', new THREE.BufferAttribute(ban, 4));
        list.push(bake(g, frame));
      }
      const L = (g, x, y, z, rx = 0, ry = 0, rz = 0) => bake(g, frame.clone().multiply(at(x, y, z, rx, ry, rz)));
      rods.push(L(new THREE.CylinderGeometry(0.05, 0.05, width + 0.5, 10), 0, 0.02, 0, 0, 0, Math.PI / 2));
      for (const sx of [-1, 1]) rods.push(L(new THREE.SphereGeometry(0.09, 10, 8), sx * (width / 2 + 0.28), 0.02, 0));
      phase += 1.7;
    };

    const right = this._wallFrames.right;
    for (const z of [-12, -6, 0, 6, 12]) addBanner(new V3(HX - 0.32, 10.6, z), right.n, 2.2, 7.2);
    const far = this._wallFrames.far;
    for (const x of [-9, 9]) addBanner(new V3(x, 11.2, -HZ + 0.32), far.n, 2.4, 7.6);
    addBanner(new V3(0, 12.4, -HZ + 0.3), far.n, 3.3, 6.3);

    const clothMesh = this._mesh(mergeGeometries(cloth), this.bannerMat, { name: 'hall-banners' });
    const trimMesh = this._mesh(mergeGeometries(trim), this.bannerTrimMat, { name: 'hall-banner-trim' });
    // vertex displacement moves them outside the static bounds slightly
    clothMesh.frustumCulled = false;
    trimMesh.frustumCulled = false;
    this._mesh(mergeGeometries(rods), this.gold, { name: 'hall-banner-rods' });
  }

  /* ------------------------------ moonlight shafts ------------------------------ */

  _buildWindowLight() {
    this._shafts = [];
    const color = new THREE.Color(0.5, 0.64, 0.95);
    this.rayMat = this._own(additiveShader({
      vertexShader: RAY_VERT,
      fragmentShader: RAY_FRAG,
      uniforms: { uTime: this._shared.uTime, uIntensity: { value: 0.33 }, uColor: { value: color } },
      side: THREE.DoubleSide,
    }));
    this.rayMat.uniforms.uTime = this._shared.uTime;
    this._rayBase = 0.33;

    this.poolMat = this._own(additiveShader({
      vertexShader: POOL_VERT,
      fragmentShader: POOL_FRAG,
      uniforms: { uIntensity: { value: 0.16 }, uColor: { value: new THREE.Color(0.55, 0.68, 1.0) } },
    }));
    this.poolMat.polygonOffset = true;
    this.poolMat.polygonOffsetFactor = -2;
    this.poolMat.polygonOffsetUnits = -2;
    this._poolBase = 0.16;

    const pools = [];
    for (const w of this._windows) {
      const a = w.center.clone();
      // moon is high and slightly towards +Z: shafts fall into the hall and land well clear of the board
      const b = new V3(a.x + 9.2, HALL_FLOOR_Y, a.z + 2.4);
      this._shafts.push({ a, b, rTop: 0.95, rBottom: 1.75 });
      const dir = new V3(b.x - a.x, 0, b.z - a.z).normalize();
      const pool = new THREE.PlaneGeometry(4.6, 2.8);
      pool.rotateX(-Math.PI / 2);
      pool.rotateY(-Math.atan2(dir.z, dir.x));
      pool.translate(b.x, HALL_FLOOR_Y + 0.005, b.z);
      pools.push(bake(pool));
    }
    const poolMesh = this._mesh(mergeGeometries(pools), this.poolMat, { name: 'hall-moon-pools' });
    poolMesh.renderOrder = 1;

    this._enhancedShafts = [];
    this.rayHaloMat = this._own(additiveShader({
      vertexShader: RAY_VERT,
      fragmentShader: RAY_FRAG,
      uniforms: { uTime: this._shared.uTime, uIntensity: { value: 0.24 }, uColor: { value: new THREE.Color(0.48, 0.64, 0.96) } },
      side: THREE.DoubleSide,
    }));
    this.rayHaloMat.uniforms.uTime = this._shared.uTime;
    this._rayHaloBase = 0.24;
    this._godRaysOn = !this.low;
    this._aoOn = !this.low;

    if (this.low) return;
    for (const s of this._shafts) {
      const len = s.a.distanceTo(s.b);
      const mid = s.a.clone().add(s.b).multiplyScalar(0.5);
      const quat = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), s.a.clone().sub(s.b).normalize());

      const g = new THREE.CylinderGeometry(s.rTop, s.rBottom, len, 18, 1, true);
      const mesh = new THREE.Mesh(g, this.rayMat);
      mesh.position.copy(mid);
      mesh.quaternion.copy(quat);
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = 4;
      mesh.name = 'hall-godray';
      this._group.add(mesh);

      // Soft outer volumetric halo layer for richer window beams on high quality levels
      const hg = new THREE.CylinderGeometry(s.rTop * 1.45, s.rBottom * 1.65, len * 1.02, 16, 1, true);
      const halo = new THREE.Mesh(hg, this.rayHaloMat);
      halo.position.copy(mid);
      halo.quaternion.copy(quat);
      halo.updateMatrix();
      halo.matrixAutoUpdate = false;
      halo.renderOrder = 3;
      halo.name = 'hall-godray-halo';
      this._group.add(halo);
      this._enhancedShafts.push(mesh, halo);
    }
  }

  /* ------------------------------ hall ambient occlusion ------------------------------ */

  _makeAoTextures() {
    // 1D soft edge-falloff strip (dark along v=0 wall/step seam, fades out to v=1)
    const strip = document.createElement('canvas');
    strip.width = 4;
    strip.height = 64;
    const sc = strip.getContext('2d');
    const sg = sc.createLinearGradient(0, 0, 0, 64);
    sg.addColorStop(0, 'rgba(6,4,3,0.68)');
    sg.addColorStop(0.28, 'rgba(6,4,3,0.34)');
    sg.addColorStop(0.65, 'rgba(6,4,3,0.10)');
    sg.addColorStop(1, 'rgba(6,4,3,0)');
    sc.fillStyle = sg;
    sc.fillRect(0, 0, 4, 64);
    const stripTex = new THREE.CanvasTexture(strip);
    this._textures.push(stripTex);

    // Radial soft crease disc for column plinth bases
    const rad = document.createElement('canvas');
    rad.width = 64;
    rad.height = 64;
    const rc = rad.getContext('2d');
    const rg = rc.createRadialGradient(32, 32, 10, 32, 32, 32);
    rg.addColorStop(0, 'rgba(6,4,3,0.62)');
    rg.addColorStop(0.48, 'rgba(6,4,3,0.38)');
    rg.addColorStop(0.8, 'rgba(6,4,3,0.10)');
    rg.addColorStop(1, 'rgba(6,4,3,0)');
    rc.fillStyle = rg;
    rc.fillRect(0, 0, 64, 64);
    const radTex = new THREE.CanvasTexture(rad);
    this._textures.push(radTex);
    return { stripTex, radTex };
  }

  _buildAmbientOcclusion() {
    const F = HALL_FLOOR_Y;
    const { stripTex, radTex } = this._makeAoTextures();
    this._aoGroup = new THREE.Group();
    this._aoGroup.name = 'hall-ao';

    const stripMat = this._own(new THREE.MeshBasicMaterial({
      map: stripTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }));
    const radMat = this._own(new THREE.MeshBasicMaterial({
      map: radTex,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }));

    const strips = [];
    // Add a flat horizontal AO strip lying on y, dark along z=0 and fading outward toward +Z before rotation.
    // (Canvas y=0 maps to uv.y=1 with flipY=true; after rotateX(-PI/2), uv.y=1 sits at -Z.)
    const addEdge = (len, width, x, y, z, rotY) => {
      const g = new THREE.PlaneGeometry(len, width);
      g.rotateX(-Math.PI / 2);
      g.translate(0, 0, width / 2);
      g.rotateY(rotY);
      g.translate(x, y, z);
      strips.push(bake(g));
    };

    const addRectLoop = (halfX, halfZ, y, width) => {
      addEdge(halfX * 2 + width, width, 0, y, halfZ, 0);
      addEdge(halfX * 2 + width, width, 0, y, -halfZ, Math.PI);
      addEdge(halfZ * 2 + width, width, halfX, y, 0, Math.PI / 2);
      addEdge(halfZ * 2 + width, width, -halfX, y, 0, -Math.PI / 2);
    };

    // Perimeter wall-to-floor seams (extend inward from ±HX / ±HZ)
    addEdge(2 * HX, 2.6, 0, F + 0.006, -HZ + 0.02, 0);
    addEdge(2 * HX, 2.6, 0, F + 0.006, HZ - 0.02, Math.PI);
    addEdge(2 * HZ, 2.6, -HX + 0.02, F + 0.006, 0, Math.PI / 2);
    addEdge(2 * HZ, 2.6, HX - 0.02, F + 0.006, 0, -Math.PI / 2);

    // Stepped dais outer seams
    addRectLoop(8.0, 8.0, F + 0.007, 1.35);
    addRectLoop(6.5, 6.5, (F + DAIS_TOP_Y) / 2 + 0.007, 1.05);
    // Board plinth contact crease on the dais top
    addRectLoop(4.85, 4.85, DAIS_TOP_Y + 0.007, 0.72);

    // Throne platform step seams (extend outward from front & sides)
    const steps = [
      { w: 10, front: -14.4, y: F + 0.007 },
      { w: 8.2, front: -15.6, y: F + 0.307 },
      { w: 6.6, front: -16.8, y: F + 0.607 },
    ];
    for (const st of steps) {
      addEdge(st.w + 0.8, 0.9, 0, st.y, st.front, 0);
      addEdge(st.front + HZ, 0.75, -st.w / 2, st.y, (st.front - HZ) / 2, -Math.PI / 2);
      addEdge(st.front + HZ, 0.75, st.w / 2, st.y, (st.front - HZ) / 2, Math.PI / 2);
    }

    const stripMesh = new THREE.Mesh(mergeGeometries(strips), stripMat);
    stripMesh.name = 'hall-ao-strips';
    stripMesh.renderOrder = 2;
    this._aoGroup.add(stripMesh);

    // Column plinth base darkening discs along all four walls
    const discs = [];
    const addDisc = (x, z, size = 2.65) => {
      const g = new THREE.PlaneGeometry(size, size);
      g.rotateX(-Math.PI / 2);
      g.translate(x, F + 0.008, z);
      discs.push(bake(g));
    };
    const sideZs = [-21, -15, -9, -3, 3, 9, 15, 21];
    for (const z of sideZs) {
      addDisc(-HX + PANEL_D, z);
      addDisc(HX - PANEL_D, z);
    }
    for (const x of [-12, -6, 6, 12]) {
      addDisc(x, -HZ + PANEL_D);
      addDisc(x, HZ - PANEL_D);
    }
    addDisc(0, HZ - PANEL_D);

    const discMesh = new THREE.Mesh(mergeGeometries(discs), radMat);
    discMesh.name = 'hall-ao-columns';
    discMesh.renderOrder = 2;
    this._aoGroup.add(discMesh);

    this._aoMaterials = [stripMat, radMat];
    this._group.add(this._aoGroup);
  }

  /* --------------------------------- dust --------------------------------- */

  _buildMotes() {
    const count = this.low ? 120 : 400;
    const rnd = mulberry(4242);
    const pos = [];
    const seeds = [];
    const sizes = [];
    const cols = [];
    // never over the board: motes there read as specks on the pieces
    // and not between the default camera and the board
    const clear = (x, y, z) => !(Math.abs(x) < 7.5 && z > -7.5 && y < 11.5);
    let tries = 0;
    while (seeds.length < count && tries < count * 20) {
      tries++;
      let x;
      let y;
      let z;
      let col;
      const inShaft = !this.low && this._shafts.length && rnd() < 0.55;
      if (inShaft) {
        const s = this._shafts[Math.floor(rnd() * this._shafts.length)];
        const t = 0.12 + rnd() * 0.83;
        const r = (s.rTop + (s.rBottom - s.rTop) * t) * Math.sqrt(rnd()) * 0.85;
        const a = rnd() * Math.PI * 2;
        x = s.a.x + (s.b.x - s.a.x) * t + Math.cos(a) * r * 0.7;
        y = s.a.y + (s.b.y - s.a.y) * t + Math.sin(a) * r * 0.5;
        z = s.a.z + (s.b.z - s.a.z) * t + Math.sin(a) * r;
        col = [0.75, 0.85, 1.0];
      } else {
        x = (rnd() * 2 - 1) * 15;
        y = HALL_FLOOR_Y + 0.6 + rnd() * 9;
        z = -17 + rnd() * 27;
        col = [1.0, 0.7, 0.42];
      }
      if (!clear(x, y, z)) continue;
      pos.push(x, y, z);
      seeds.push(rnd());
      sizes.push(0.025 + rnd() * 0.035);
      const b = inShaft ? 1.0 : 0.55;
      cols.push(col[0] * b, col[1] * b, col[2] * b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(cols, 3));
    this.moteMat = this._own(additiveShader({
      vertexShader: MOTE_VERT,
      fragmentShader: MOTE_FRAG,
      uniforms: { uTime: this._shared.uTime, uViewH: { value: 800 }, uIntensity: { value: 1.4 } },
    }));
    this.moteMat.uniforms.uTime = this._shared.uTime;
    this._moteBase = 1.4;
    const pts = new THREE.Points(g, this.moteMat);
    pts.name = 'hall-motes';
    pts.frustumCulled = false;
    pts.renderOrder = 5;
    const size = new THREE.Vector2();
    pts.onBeforeRender = (renderer) => {
      renderer.getDrawingBufferSize(size);
      this.moteMat.uniforms.uViewH.value = size.y;
    };
    this._group.add(pts);
  }

  /* --------------------------------- runtime --------------------------------- */

  update(dt, elapsed) {
    const t = Number.isFinite(elapsed) ? elapsed : this._time + (dt || 0);
    this._time = t;
    this._shared.uTime.value = t;
    const k = 1 - FOCUS_DIM * this._focus;
    for (const light of this._lights) {
      const s = light.userData.seed;
      const n = noise1(t * 7.3 + s) * 0.55 + noise1(t * 17.9 + s * 2.1) * 0.3 + noise1(t * 2.1 + s * 0.7) * 0.15;
      light.intensity = TORCH_INTENSITY * k * (0.72 + 0.42 * n);
      const b = light.userData.base;
      light.position.set(
        b.x + (noise1(t * 3.1 + s * 5) - 0.5) * 0.06,
        b.y + (noise1(t * 4.3 + s * 3) - 0.5) * 0.08,
        b.z + (noise1(t * 3.7 + s * 9) - 0.5) * 0.06,
      );
    }
  }

  // Performance governor hook: switch the torch point lights off (flames and glows stay).
  setTorchLights(on) {
    for (const light of this._lights) light.visible = Boolean(on);
  }

  // Quality hook: layered volumetric god rays and hall contact AO only run on higher tiers.
  setAtmosphere({ godRays = true, ao = true } = {}) {
    this._godRaysOn = Boolean(godRays);
    this._aoOn = Boolean(ao);
    for (const m of this._enhancedShafts || []) m.visible = this._godRaysOn;
    if (this._aoGroup) this._aoGroup.visible = this._aoOn;
    this._moteBase = this._godRaysOn ? 1.55 : 0.9;
    this.setFocus(this._focus);
  }

  setFocus(f) {
    this._focus = THREE.MathUtils.clamp(Number(f) || 0, 0, 1);
    const k = 1 - FOCUS_DIM * this._focus;
    this.glowMat.uniforms.uIntensity.value = k;
    this.flameMat.uniforms.uIntensity.value = 1 - 0.35 * this._focus;
    this.rayMat.uniforms.uIntensity.value = this._rayBase * k * (this._godRaysOn ? 1.28 : 0.0);
    if (this.rayHaloMat) this.rayHaloMat.uniforms.uIntensity.value = this._rayHaloBase * k * (this._godRaysOn ? 1.0 : 0.0);
    this.poolMat.uniforms.uIntensity.value = this._poolBase * k;
    this.moteMat.uniforms.uIntensity.value = this._moteBase * k;
    this.glassMat.color.copy(this._glassBase).multiplyScalar(1 - 0.5 * this._focus);
    for (const light of this._lights) light.intensity = TORCH_INTENSITY * k * 0.9;
  }

  /**
   * A cheap stand-in of the hall for PMREMGenerator.fromScene(): dim stone box, crimson banner
   * patches, cool window panels and hot torch blobs at the real positions.
   */
  getEnvironmentScene() {
    if (this._envScene) return this._envScene;
    const env = new THREE.Scene();
    const basic = (r, g, b, side = THREE.FrontSide) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side });
    const add = (geo, mat, x, y, z, ry = 0, rx = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, 0);
      env.add(m);
      return m;
    };
    add(new THREE.BoxGeometry(2 * HX, WALL_H, 2 * HZ), basic(0.05, 0.037, 0.028, THREE.BackSide), 0, HALL_FLOOR_Y + WALL_H / 2, 0);
    add(new THREE.PlaneGeometry(2 * HX, 2 * HZ), basic(0.075, 0.058, 0.045), 0, HALL_FLOOR_Y + 0.02, 0, 0, -Math.PI / 2);
    add(new THREE.PlaneGeometry(2 * HX, 2 * HZ), basic(0.008, 0.006, 0.005), 0, CEIL_Y - 0.5, 0, 0, Math.PI / 2);
    // warm torch-lit zones on the walls
    const warm = basic(0.32, 0.14, 0.05);
    for (const tch of this._torches) {
      const p = tch.flame;
      const g = new THREE.CircleGeometry(2.2, 20);
      const m = add(g, warm, p.x - tch.n.x * 0.3, p.y, p.z - tch.n.z * 0.3);
      m.lookAt(p.clone().add(tch.n));
      add(new THREE.SphereGeometry(0.35, 12, 8), basic(16, 7, 2.2), p.x, p.y + 0.3, p.z);
    }
    // moonlit windows
    const moon = basic(1.4, 1.75, 2.6);
    for (const w of this._windows) {
      const m = add(new THREE.PlaneGeometry(w.width, w.height), moon, w.center.x + 0.05, w.center.y, w.center.z);
      m.lookAt(w.center.clone().add(w.n));
    }
    // crimson banners
    const red = basic(0.22, 0.015, 0.02);
    for (const z of [-12, -6, 0, 6, 12]) add(new THREE.PlaneGeometry(2.2, 7.2), red, HX - 0.3, 7, z, -Math.PI / 2);
    for (const x of [-9, 0, 9]) add(new THREE.PlaneGeometry(2.6, 7), red, x, 8, -HZ + 0.3);
    // gold throne glint
    add(new THREE.BoxGeometry(2.8, 5, 1), basic(0.35, 0.22, 0.08), 0, 2, -18.8);
    this._envScene = env;
    return env;
  }

  dispose() {
    this.scene?.remove(this._group);
    this._group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    for (const m of this._materials) m.dispose();
    for (const t of new Set(this._textures)) t.dispose();
    if (this._envScene) {
      this._envScene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      this._envScene = null;
    }
    this._lights.length = 0;
    this._materials.length = 0;
    this._textures.length = 0;
  }
}
