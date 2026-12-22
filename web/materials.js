/**
 * Procedural PBR material library for the throne hall.
 *
 * Every surface gets a colour map, a normal map (derived from a height field with a Sobel filter)
 * and a roughness map, generated once at startup from seeded, tileable fractal noise. No downloads
 * are needed; if real photo textures are later placed under /static/textures/<name>/ and listed in
 * /static/textures/manifest.json, they replace the procedural maps automatically.
 */
import * as THREE from 'three';

/* ----------------------------------- noise ----------------------------------- */

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tileable 2D value noise: the lattice wraps at `period`, so textures repeat without seams.
function makeNoise(seed) {
  const rand = mulberry32(seed);
  const N = 256;
  const lattice = new Float32Array(N * N);
  for (let i = 0; i < lattice.length; i++) lattice[i] = rand();
  const fade = (t) => t * t * (3 - 2 * t);
  const noise = (x, y, period) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const x0 = ((xi % period) + period) % period;
    const y0 = ((yi % period) + period) % period;
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const a = lattice[(y0 & 255) * N + (x0 & 255)];
    const b = lattice[(y0 & 255) * N + (x1 & 255)];
    const c = lattice[(y1 & 255) * N + (x0 & 255)];
    const d = lattice[(y1 & 255) * N + (x1 & 255)];
    const u = fade(xf);
    const v = fade(yf);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  // Fractal Brownian motion in [0, 1]; u, v in [0, 1) texture space
  const fbm = (u, v, baseFreq, octaves = 5, gain = 0.5) => {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    let f = baseFreq;
    for (let o = 0; o < octaves; o++) {
      sum += noise(u * f, v * f, f) * amp;
      norm += amp;
      amp *= gain;
      f *= 2;
    }
    return sum / norm;
  };
  return { noise, fbm, rand };
}

/* ------------------------------ map construction ------------------------------ */

function toCanvasTexture(size, writer, { srgb = false, repeat = 1 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  writer(img.data);
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

// Builds colour / normal / roughness textures from per-pixel callbacks.
// sample(u, v) returns { r, g, b (0..1 linear-ish sRGB), h (height 0..1), rough (0..1) }
function buildSurface(size, sample, { normalStrength = 2.0 } = {}) {
  const n = size * size;
  const col = new Float32Array(n * 3);
  const height = new Float32Array(n);
  const rough = new Float32Array(n);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const s = sample(x / size, y / size);
      col[i * 3] = s.r;
      col[i * 3 + 1] = s.g;
      col[i * 3 + 2] = s.b;
      height[i] = s.h;
      rough[i] = s.rough;
    }
  }
  const map = toCanvasTexture(size, (d) => {
    for (let i = 0; i < n; i++) {
      d[i * 4] = Math.min(255, Math.max(0, col[i * 3] * 255));
      d[i * 4 + 1] = Math.min(255, Math.max(0, col[i * 3 + 1] * 255));
      d[i * 4 + 2] = Math.min(255, Math.max(0, col[i * 3 + 2] * 255));
      d[i * 4 + 3] = 255;
    }
  }, { srgb: true });
  const normalMap = toCanvasTexture(size, (d) => {
    const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
        const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
        let nx = -dx * normalStrength;
        let ny = dy * normalStrength;
        let nz = 1;
        const len = Math.hypot(nx, ny, nz);
        nx /= len;
        ny /= len;
        nz /= len;
        const i = (y * size + x) * 4;
        d[i] = (nx * 0.5 + 0.5) * 255;
        d[i + 1] = (ny * 0.5 + 0.5) * 255;
        d[i + 2] = (nz * 0.5 + 0.5) * 255;
        d[i + 3] = 255;
      }
    }
  });
  const roughnessMap = toCanvasTexture(size, (d) => {
    for (let i = 0; i < n; i++) {
      const v = Math.min(255, Math.max(0, rough[i] * 255));
      // three.js reads roughness from the green channel
      d[i * 4] = v;
      d[i * 4 + 1] = v;
      d[i * 4 + 2] = v;
      d[i * 4 + 3] = 255;
    }
  });
  return { map, normalMap, roughnessMap };
}

const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const hex = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

/* --------------------------------- surfaces --------------------------------- */

// Polished marble: turbulent sine veins (the classic Perlin marble), a second finer vein family,
// soft cloudy colour drift, and slightly etched (lower, rougher) veins.
function marble(size, seed, { base, cloud, vein, vein2, veinScale = 4, sharp = 10, rough = 0.12 }) {
  const { fbm } = makeNoise(seed);
  const B = hex(base);
  const C = hex(cloud);
  const V = hex(vein);
  const V2 = hex(vein2 ?? vein);
  return buildSurface(size, (u, v) => {
    const turb = fbm(u, v, 4, 6);
    const t1 = Math.sin((u * veinScale + v * veinScale * 0.6) * Math.PI * 2 + turb * 9.0);
    const v1 = Math.pow(1 - Math.abs(t1), sharp);
    const turb2 = fbm(u + 0.37, v + 0.11, 8, 5);
    const t2 = Math.sin((v * veinScale * 2.3 - u * veinScale) * Math.PI * 2 + turb2 * 12.0);
    const v2 = Math.pow(1 - Math.abs(t2), sharp * 2.5) * 0.6;
    const cl = smooth(0.35, 0.75, fbm(u + 0.7, v + 0.2, 3, 5));
    let r = lerp(B[0], C[0], cl * 0.6);
    let g = lerp(B[1], C[1], cl * 0.6);
    let b = lerp(B[2], C[2], cl * 0.6);
    r = lerp(r, V[0], v1 * 0.85);
    g = lerp(g, V[1], v1 * 0.85);
    b = lerp(b, V[2], v1 * 0.85);
    r = lerp(r, V2[0], v2);
    g = lerp(g, V2[1], v2);
    b = lerp(b, V2[2], v2);
    const fine = fbm(u, v, 64, 2);
    return {
      r, g, b,
      h: 0.5 - v1 * 0.08 - v2 * 0.04 + fine * 0.02,
      rough: rough + v1 * 0.08 + fine * 0.04,
    };
  }, { normalStrength: 1.2 });
}

// Cut stone blocks laid in courses: per-block tint, chipped edges, recessed dark mortar, grime.
function stoneBlocks(size, seed, { rows, colsPerRow, base, mortar, tintVar = 0.12, mortarW = 0.012, chip = 0.02, rough = 0.85, moss = 0 }) {
  const { fbm, rand } = makeNoise(seed);
  const B = hex(base);
  const M = hex(mortar);
  // Pre-roll block layout: each course has its own random joints
  const courses = [];
  for (let rI = 0; rI < rows; rI++) {
    const joints = [0];
    let x = (rI % 2) * (0.5 / colsPerRow) + (rand() - 0.5) * 0.04;
    while (x < 1) {
      joints.push(x);
      x += (0.65 + rand() * 0.7) / colsPerRow;
    }
    const tints = joints.map(() => 1 + (rand() - 0.5) * tintVar * 2);
    const warm = joints.map(() => (rand() - 0.5) * 0.05);
    courses.push({ joints: joints.slice(1), tints, warm });
  }
  return buildSurface(size, (u, v) => {
    const rowF = v * rows;
    const rI = Math.min(rows - 1, Math.floor(rowF));
    const fy = rowF - rI;
    const course = courses[rI];
    const j = course.joints;
    let bI = 0;
    while (bI < j.length && u >= j[bI]) bI++;
    const left = bI === 0 ? j[j.length - 1] - 1 : j[bI - 1];
    const right = bI === j.length ? j[0] + 1 : j[bI];
    const width = right - left;
    const fx = (u - left) / width;
    // distance to the nearest block edge, in texture units, roughened so edges look chipped
    const edgeNoise = (fbm(u, v, 24, 3) - 0.5) * chip;
    const dEdge = Math.min(fx * width, (1 - fx) * width, fy / rows, (1 - fy) / rows) + edgeNoise;
    const inMortar = dEdge < mortarW;
    const bevel = smooth(mortarW, mortarW * 3.2, dEdge);
    const grime = fbm(u, v, 6, 5);
    const pits = Math.pow(fbm(u + 0.3, v + 0.9, 32, 3), 3);
    const tint = course.tints[bI % course.tints.length];
    const warm = course.warm[bI % course.warm.length];
    let r = B[0] * tint * (0.82 + grime * 0.36) + warm;
    let g = B[1] * tint * (0.82 + grime * 0.36);
    let b = B[2] * tint * (0.82 + grime * 0.36) - warm;
    if (moss > 0) {
      const m = smooth(0.62, 0.8, fbm(u + 0.5, v, 5, 5)) * moss * (1 - bevel * 0.6);
      r = lerp(r, 0.22, m);
      g = lerp(g, 0.27, m);
      b = lerp(b, 0.16, m);
    }
    r *= 1 - pits * 0.5;
    g *= 1 - pits * 0.5;
    b *= 1 - pits * 0.5;
    if (inMortar) {
      const mn = 0.7 + fbm(u, v, 40, 2) * 0.5;
      return { r: M[0] * mn, g: M[1] * mn, b: M[2] * mn, h: 0.05, rough: 0.95 };
    }
    return {
      r, g, b,
      h: 0.25 + 0.6 * bevel + grime * 0.12 - pits * 0.2,
      rough: Math.min(1, rough + (1 - grime) * 0.1 + pits * 0.1),
    };
  }, { normalStrength: 3.5 });
}

// Brushed/aged gold: directional micro-streaks, tarnish in the low spots
function brushedGold(size, seed) {
  const { fbm, noise } = makeNoise(seed);
  const G = hex(0xd9ab52);
  return buildSurface(size, (u, v) => {
    const streak = noise(u * 2, v * 256, 256) * 0.6 + noise(u * 4, v * 512, 512) * 0.4;
    const tarnish = smooth(0.55, 0.85, fbm(u, v, 4, 5));
    const k = 0.9 + streak * 0.15 - tarnish * 0.25;
    return {
      r: G[0] * k, g: G[1] * k * 0.98, b: G[2] * k * 0.9,
      h: 0.5 + streak * 0.05,
      rough: 0.22 + streak * 0.12 + tarnish * 0.25,
    };
  }, { normalStrength: 0.6 });
}

// Heavy woven fabric (banners): warp/weft threads with fibre noise
function wovenFabric(size, seed, { base }) {
  const { fbm } = makeNoise(seed);
  const B = hex(base);
  const threads = 128;
  return buildSurface(size, (u, v) => {
    const wx = Math.sin(u * threads * Math.PI * 2);
    const wy = Math.sin(v * threads * Math.PI * 2);
    const over = (Math.floor(u * threads) + Math.floor(v * threads)) % 2 === 0 ? wx : wy;
    const fibre = fbm(u, v, 48, 3);
    const fold = fbm(u, v, 3, 4);
    const k = 0.78 + over * 0.08 + fibre * 0.16 + fold * 0.12;
    return { r: B[0] * k, g: B[1] * k, b: B[2] * k, h: 0.5 + over * 0.25, rough: 0.82 + fibre * 0.1 };
  }, { normalStrength: 1.5 });
}

/* ------------------------------- public library ------------------------------- */

const SURFACE_SIZE = 512;

/**
 * Creates the shared materials. Keys:
 *   whiteMarble, blackMarble   polished stone for board squares and the chess pieces
 *   frameMarble                dark veined marble for the board frame / dais trim
 *   gold                       aged brushed gold (inlays, crowns, sconces)
 *   floorStone                 worn medieval flagstones
 *   wallStone                  cut ashlar castle wall / columns
 *   bannerFabric               crimson woven cloth
 * Each material's maps are tileable; set material.map.repeat (and the normal/roughness repeats)
 * via setRepeat(material, x, y).
 */
export function createMaterialLibrary(renderer) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const finish = (set) => {
    for (const t of Object.values(set)) t.anisotropy = aniso;
    return set;
  };

  const whiteSet = finish(marble(SURFACE_SIZE, 11, {
    base: 0xefebe4, cloud: 0xdcd6cc, vein: 0x8f8a84, vein2: 0xb7b0a6, veinScale: 3, sharp: 14, rough: 0.1,
  }));
  const blackSet = finish(marble(SURFACE_SIZE, 23, {
    base: 0x141417, cloud: 0x22232a, vein: 0xd8d2c6, vein2: 0x9a8a6a, veinScale: 2.5, sharp: 22, rough: 0.09,
  }));
  const frameSet = finish(marble(SURFACE_SIZE, 37, {
    base: 0x2a1d18, cloud: 0x3d2a22, vein: 0xc9a46a, vein2: 0x6d4a35, veinScale: 2, sharp: 18, rough: 0.16,
  }));
  const goldSet = finish(brushedGold(256, 5));
  const floorSet = finish(stoneBlocks(SURFACE_SIZE, 41, {
    rows: 4, colsPerRow: 3, base: 0x8c8478, mortar: 0x2a2622, tintVar: 0.14, mortarW: 0.008, chip: 0.03, rough: 0.82, moss: 0.25,
  }));
  const wallSet = finish(stoneBlocks(SURFACE_SIZE, 59, {
    rows: 8, colsPerRow: 3, base: 0x8a7e6c, mortar: 0x3a332c, tintVar: 0.16, mortarW: 0.007, chip: 0.025, rough: 0.9,
  }));
  const fabricSet = finish(wovenFabric(SURFACE_SIZE, 71, { base: 0x7a1016 }));

  const lib = {
    whiteMarble: new THREE.MeshPhysicalMaterial({
      ...whiteSet, color: 0xffffff, roughness: 1, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.08,
    }),
    blackMarble: new THREE.MeshPhysicalMaterial({
      ...blackSet, color: 0xffffff, roughness: 1, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.06,
    }),
    frameMarble: new THREE.MeshPhysicalMaterial({
      ...frameSet, color: 0xffffff, roughness: 1, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.1,
    }),
    gold: new THREE.MeshStandardMaterial({ ...goldSet, color: 0xffffff, metalness: 1, roughness: 1 }),
    floorStone: new THREE.MeshStandardMaterial({ ...floorSet, color: 0xffffff, roughness: 1, metalness: 0 }),
    wallStone: new THREE.MeshStandardMaterial({ ...wallSet, color: 0xffffff, roughness: 1, metalness: 0 }),
    bannerFabric: new THREE.MeshStandardMaterial({ ...fabricSet, color: 0xffffff, roughness: 1, metalness: 0, side: THREE.DoubleSide }),
  };
  upgradeFromPhotoTextures(lib);
  return lib;
}

export function setRepeat(material, x, y = x) {
  for (const key of ['map', 'normalMap', 'roughnessMap']) {
    const t = material[key];
    if (t) t.repeat.set(x, y);
  }
}

// A material whose maps are offset/rotated per instance (e.g. each board square shows a different
// part of the slab) while sharing the same underlying images.
// Matte (Lambert) copy of a stone/fabric material for large background surfaces such as the hall
// walls and floor. They fill most of the screen, and rough stone shows no real specular, so the
// full physically-based BRDF (and its environment-map lookups) cost a lot of GPU time per pixel
// for almost no visible difference. Keeps the colour map, relief (normal map) and alpha.
export function toMatte(src, { ambientLift = 1.18 } = {}) {
  const m = new THREE.MeshLambertMaterial({
    color: src.color.clone().multiplyScalar(ambientLift),
    map: src.map || null,
    normalMap: src.normalMap || null,
    alphaMap: src.alphaMap || null,
    alphaTest: src.alphaTest || 0,
    side: src.side,
    transparent: src.transparent,
    opacity: src.opacity,
  });
  if (src.normalScale) m.normalScale.copy(src.normalScale);
  m.name = src.name;
  m.userData = { ...src.userData };
  src.dispose();
  return m;
}

export function variantOf(material, { offsetX = Math.random(), offsetY = Math.random(), rotation = 0, repeat = 1 } = {}) {
  const m = material.clone();
  for (const key of ['map', 'normalMap', 'roughnessMap']) {
    const src = material[key];
    if (!src) continue;
    const t = src.clone();
    t.needsUpdate = true;
    // remembered so a photo texture installed later reaches every variant too
    (src.userData.variants ||= []).push(t);
    t.offset.set(offsetX, offsetY);
    t.center.set(0.5, 0.5);
    t.rotation = rotation;
    t.repeat.set(repeat, repeat);
    m[key] = t;
  }
  return m;
}

// Optional: real photographed CC0 textures (REALISM_ASSETS.md) win over the procedural ones.
// manifest.json: { "whiteMarble": { "map": "whiteMarble/color.jpg", "normalMap": "...", "roughnessMap": "..." }, ... }
// The photo replaces the image inside the existing texture objects, so every material already
// cloned from the library (board squares, pieces, warriors, the matte hall copies) picks it up,
// keeping each one's own repeat, offset and colour space.
function upgradeFromPhotoTextures(lib) {
  fetch('/static/textures/manifest.json')
    .then((res) => (res.ok ? res.json() : null))
    .then((manifest) => {
      if (!manifest) return;
      const loader = new THREE.ImageLoader();
      for (const [key, files] of Object.entries(manifest)) {
        const mat = lib[key];
        if (!mat || !files || typeof files !== 'object') continue;
        for (const [slot, file] of Object.entries(files)) {
          const tex = mat[slot];
          if (!['map', 'normalMap', 'roughnessMap'].includes(slot) || !tex) continue;
          loader.load(`/static/textures/${file}`, (img) => {
            tex.image = img;
            tex.needsUpdate = true;
            for (const v of tex.userData.variants || []) v.needsUpdate = true;
          }, undefined, () => console.warn(`Photo texture missing: ${file}`));
        }
      }
    })
    .catch((err) => console.info('No photo texture manifest; using procedural materials', err?.message ?? ''));
}
