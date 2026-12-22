/**
 * Marble battles: capture fights performed by the sculpted marble pieces themselves.
 *
 * The attacker moves with weight (hops, bounds, slides or glides depending on the piece) and
 * strikes with a body blow pivoting on the edge of its base; the victim cracks, then breaks into
 * real 3D fragments that fly, tumble, bounce and settle on the board under gravity. Each piece
 * fights its own way:
 *   pawn    headbutt  two knocks: the first chips and cracks, the second breaks it
 *   knight  stomp     bounds in, vaults high and crashes down on top of the victim
 *   bishop  cleave    rears back and brings the mitre down like an axe, splitting it in two
 *   rook    ram       backs up and charges; the victim is launched and smashes on landing
 *   queen   flurry    pirouetting strikes: chip, chip, then the blow that bursts it apart
 *   king    crush     rises up and slams down with his full weight
 * A captured King (regicide / checkmate) topples over in slow motion and breaks on the board.
 *
 * Interface matches DuelDirector (combat.js): constructor(arena, cfg), update(dt) returning
 * { done, timeScale, focus, center, impact, bloom }, meshes(), `attacker`, plus dispose().
 * Fragments are InstancedMeshes (3 draw calls per break), so a break costs almost nothing.
 */
import * as THREE from 'three';
import { Spring, smoothNoise } from './combat.js';

const FLOOR_Y = 0.03;
const DAIS_Y = -0.8;
const BOARD_HALF = 4.6;
const GRAVITY = 6.0; // matches combat.js: 9.8 m/s^2 in board units
const UP = new THREE.Vector3(0, 1, 0);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => clamp(v, 0, 1);
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutQuad = (t) => 1 - (1 - t) * (1 - t);
const easeInQuad = (t) => t * t;
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);

const DUST_COLOR = { white: 0xe8e2d6, black: 0x57504a };

/* ------------------------------------------------------------------------------------------------
 * Crack overlay: a spider-web of fracture lines that grows outward from the point of impact.
 * The texture stores the crack mask in R and the distance along the crack in G, so a single
 * uniform (uGrow) makes the fractures race across the stone.
 * --------------------------------------------------------------------------------------------- */
let crackTexture = null;
export function getCrackTexture() {
  if (crackTexture) return crackTexture;
  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const maxD = 520;
  const branch = (x, y, ang, len, width, d0, depth) => {
    let px = x;
    let py = y;
    let d = d0;
    let a = ang;
    const steps = Math.max(4, Math.round(len / 12));
    for (let i = 0; i < steps; i++) {
      a += (Math.random() - 0.5) * 0.75;
      const seg = (len / steps) * (0.7 + Math.random() * 0.6);
      const nx = px + Math.cos(a) * seg;
      const ny = py + Math.sin(a) * seg * 0.85;
      d += seg;
      ctx.strokeStyle = `rgb(255,${Math.min(255, Math.round((d / maxD) * 255))},0)`;
      ctx.lineWidth = Math.max(1.2, width * (1 - (i / steps) * 0.65));
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      if (depth < 2 && Math.random() < 0.2) {
        const turn = (Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 0.6);
        branch(nx, ny, a + turn, len * 0.45, width * 0.6, d, depth + 1);
      }
      px = nx;
      py = ny;
    }
  };
  const origin = { x: W * 0.5, y: H * 0.42 };
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
    branch(origin.x, origin.y, a, 170 + Math.random() * 240, 4.2, 0, 0);
  }
  // a few rings of short cross-cracks around the point of impact (crushed zone)
  for (let r = 18; r < 70; r += 22) {
    for (let k = 0; k < 7; k++) {
      const a = Math.random() * Math.PI * 2;
      branch(origin.x + Math.cos(a) * r, origin.y + Math.sin(a) * r * 0.85, a + Math.PI / 2, 26, 2.2, r, 2);
    }
  }
  crackTexture = new THREE.CanvasTexture(canvas);
  crackTexture.anisotropy = 4;
  return crackTexture;
}

const CRACK_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const CRACK_FRAGMENT = /* glsl */ `
  uniform sampler2D map;
  uniform float uGrow;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    vec4 t = texture2D(map, vUv);
    float reached = smoothstep(uGrow + 0.02, uGrow - 0.03, t.g);
    float a = smoothstep(0.2, 0.75, t.r) * reached * uOpacity;
    if (a < 0.02) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

// Crack materials are pooled, never disposed: disposing a ShaderMaterial drops its shader from
// three's shader cache, and the next fight would compile the same program all over again.
const crackPool = [];
function makeCrackMaterial(color) {
  const mat = crackPool.pop() || createCrackMaterial();
  mat.uniforms.uGrow.value = 0;
  // dark fissures on white stone; on black stone the fresh break shows pale
  if (color === 'white') mat.uniforms.uColor.value.setRGB(0.06, 0.055, 0.05);
  else mat.uniforms.uColor.value.setRGB(0.55, 0.52, 0.48);
  return mat;
}
export function releaseCrackMaterial(mat) {
  if (mat && !crackPool.includes(mat)) crackPool.push(mat);
}
function createCrackMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: getCrackTexture() },
      uGrow: { value: 0 },
      uOpacity: { value: 0.92 },
      uColor: { value: new THREE.Color() },
    },
    vertexShader: CRACK_VERTEX,
    fragmentShader: CRACK_FRAGMENT,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

/** Lays fracture lines over a marble piece, centred on the side facing `towardWorld`. */
export function addCracks(piece, towardWorld) {
  const color = piece.userData.color;
  const material = makeCrackMaterial(color);
  piece.updateWorldMatrix(true, false);
  const local = towardWorld.clone().applyQuaternion(piece.getWorldQuaternion(new THREE.Quaternion()).invert());
  // LatheGeometry maps u = 0.5 to local -Z, so turn the overlay until that faces the blow
  const yaw = Math.atan2(-local.x, -local.z);
  const overlays = [];
  piece.traverse((o) => {
    if (o.isMesh && o.material?.userData?.role === 'body') {
      const overlay = new THREE.Mesh(o.geometry, material);
      overlay.rotation.y = yaw;
      overlay.scale.setScalar(1.004);
      overlay.renderOrder = 3;
      overlay.castShadow = false;
      overlay.userData.crackOverlay = true;
      o.add(overlay);
      overlays.push(overlay);
    }
  });
  return { material, overlays };
}

/* ------------------------------------------------------------------------------------------------
 * Fragment shapes: irregular faceted stones (jittered icosahedra / dodecahedra, flat shaded) so
 * each fragment shows sharp fracture facets that catch the light as it tumbles.
 * --------------------------------------------------------------------------------------------- */
let chunkGeometries = null;
function getChunkGeometries() {
  if (chunkGeometries) return chunkGeometries;
  const jitter = (geo, amount, seed) => {
    const pos = geo.attributes.position;
    const offsets = new Map();
    let s = seed;
    const rnd = () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    for (let i = 0; i < pos.count; i++) {
      const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
      if (!offsets.has(key)) offsets.set(key, 1 + (rnd() - 0.5) * 2 * amount);
      const k = offsets.get(key);
      pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k);
    }
    geo.computeVertexNormals();
    return geo;
  };
  chunkGeometries = [
    jitter(new THREE.IcosahedronGeometry(1, 0), 0.32, 11),
    jitter(new THREE.DodecahedronGeometry(1, 0), 0.28, 23),
    jitter(new THREE.IcosahedronGeometry(1, 0).scale(1, 0.62, 1.25), 0.3, 37),
  ];
  return chunkGeometries;
}

/* Volume of a piece as a radius-per-height table, so fragments fill its actual silhouette */
const profileCache = new Map();
const BINS = 12;
export function getVolumeProfile(piece) {
  const type = piece.userData.pieceType;
  if (profileCache.has(type)) return profileCache.get(type);
  const height = piece.userData.height || 0.8;
  const r = new Array(BINS).fill(0);
  piece.updateWorldMatrix(true, true);
  const inv = piece.matrixWorld.clone().invert();
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  piece.traverse((o) => {
    if (!o.isMesh || o.userData.crackOverlay || o.name === 'hq-halo' || o.name === 'contact-shadow') return;
    m.multiplyMatrices(inv, o.matrixWorld);
    const pos = o.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 1500));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      const b = clamp(Math.floor((v.y / height) * BINS), 0, BINS - 1);
      r[b] = Math.max(r[b], Math.hypot(v.x, v.z));
    }
  });
  for (let b = 0; b < BINS; b++) r[b] = Math.max(0.035, r[b]);
  const prof = { height, r };
  profileCache.set(type, prof);
  return prof;
}

/* The marble parts of a statue (weapons and shields are thrown clear, not shattered), weighted by
 * the stone in each so a torso yields more fragments than a gauntlet. */
function collectStoneParts(root) {
  const list = [];
  let volume = 0;
  const center = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || !o.visible || o.userData.loose || o.userData.crackOverlay) return;
    const role = o.material?.userData?.role;
    if (role !== 'body' && role !== 'cloak') return;
    const g = o.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const box = g.boundingBox;
    const sz = box.getSize(new THREE.Vector3()).multiply(o.getWorldScale(new THREE.Vector3()));
    const vol = Math.max(1e-6, sz.x * sz.y * sz.z * 0.55);
    const c = box.getCenter(new THREE.Vector3()).applyMatrix4(o.matrixWorld);
    center.addScaledVector(c, vol);
    volume += vol;
    const m = o.matrixWorld;
    list.push({
      vol,
      size: Math.cbrt(vol),
      sample(skin) {
        const t = skin ? 0.5 : 0.32;
        const v = new THREE.Vector3(
          lerp(box.min.x, box.max.x, 0.5 + rand(-t, t)),
          lerp(box.min.y, box.max.y, 0.5 + rand(-t, t)),
          lerp(box.min.z, box.max.z, 0.5 + rand(-t, t)),
        );
        return v.applyMatrix4(m);
      },
    });
  });
  center.divideScalar(volume || 1);
  return {
    volume,
    center,
    pick() {
      let u = Math.random() * volume;
      for (const p of list) {
        u -= p.vol;
        if (u <= 0) return p;
      }
      return list[list.length - 1];
    },
  };
}

function bodyMaterialOf(piece) {
  let mat = null;
  piece.traverse((o) => {
    if (!mat && o.isMesh && o.material?.userData?.role === 'body') mat = o.material;
  });
  return mat;
}

/* ------------------------------------------------------------------------------------------------
 * MarbleShatter: a piece broken into rigid fragments with gravity, spin, floor bounces with
 * restitution, rolling friction and sleep. `chips` mode knocks a few flakes off without
 * breaking the piece.
 * --------------------------------------------------------------------------------------------- */
export class MarbleShatter {
  constructor(parent, piece, {
    mode = 'burst',
    dir = new THREE.Vector3(0, 0, -1),
    power = 1,
    inheritVel = null,
    contact = null,
    onRubble = null,
  } = {}) {
    this.parent = parent;
    this.onRubble = onRubble;
    this.fade = 0;
    this.awake = 0;
    piece.updateWorldMatrix(true, true);
    // statue warriors are many carved parts: fragments are cut from the parts themselves
    const parts = piece.userData.warrior ? collectStoneParts(piece) : null;
    const prof = parts ? { height: piece.userData.height || 1, r: new Array(BINS).fill(0.1) } : getVolumeProfile(piece);
    const src = bodyMaterialOf(piece);
    const mat = src ? src.clone() : new THREE.MeshStandardMaterial({ color: 0xdddddd });
    mat.transparent = false;
    mat.opacity = 1;
    mat.depthWrite = true;
    // fresh fracture faces are sugary and matte compared with the polished skin
    if (mat.clearcoat !== undefined && mat.clearcoat > 0) mat.clearcoat *= 0.45;
    this.material = mat;

    const geos = getChunkGeometries();
    const chips = mode === 'chips';
    const coreCount = chips ? 0 : parts ? clamp(Math.round(parts.volume * 9000), 56, 96) : clamp(Math.round(34 + 30 * prof.height), 40, 66);
    const gritCount = chips ? 10 : parts ? 34 : 26;
    const total = coreCount + gritCount;
    const per = [0, 0, 0];
    for (let i = 0; i < total; i++) per[i % 3] += 1;
    this.meshes = geos.map((g, k) => {
      const im = new THREE.InstancedMesh(g, mat, Math.max(1, per[k]));
      im.count = per[k];
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.layers.enable(3); // mirrored in the polished board (realism.js REFLECT_LAYER)
      parent.add(im);
      return im;
    });

    const world = piece.matrixWorld;
    const com = parts ? parts.center.clone() : new THREE.Vector3(0, prof.height * 0.45, 0).applyMatrix4(world);
    const pieceQ = piece.getWorldQuaternion(new THREE.Quaternion());
    const side = new THREE.Vector3().crossVectors(UP, dir).normalize();
    const contactLocal = contact
      ? contact.clone().applyMatrix4(world.clone().invert())
      : null;
    const contactAngle = contactLocal ? Math.atan2(contactLocal.z, contactLocal.x) : 0;
    const contactY = contactLocal ? clamp(contactLocal.y, 0.05, prof.height * 0.95) : prof.height * 0.5;
    const tint = new THREE.Color();
    const counters = [0, 0, 0];
    this.chunks = [];

    // fragments are drawn from bins in proportion to the stone in them (radius^2)
    const weights = prof.r.map((x) => x * x);
    const wSum = weights.reduce((a, b) => a + b, 0);
    const pickBin = () => {
      let u = Math.random() * wSum;
      for (let b = 0; b < BINS; b++) {
        u -= weights[b];
        if (u <= 0) return b;
      }
      return BINS - 1;
    };

    for (let i = 0; i < total; i++) {
      const grit = i >= coreCount;
      const k = i % 3;
      let lx;
      let ly;
      let lz;
      let size;
      if (!grit) {
        const b = pickBin();
        ly = ((b + Math.random()) / BINS) * prof.height;
        const rr = prof.r[b];
        const a = Math.random() * Math.PI * 2;
        const rad = rr * 0.6 * Math.sqrt(Math.random());
        lx = Math.cos(a) * rad;
        lz = Math.sin(a) * rad;
        size = clamp(rr * rand(0.24, 0.46) * (Math.random() < 0.18 ? 1.45 : 1), 0.022, 0.1);
      } else {
        // flakes come off the skin, mostly around the point of impact
        ly = chips ? clamp(contactY + rand(-0.08, 0.08), 0.02, prof.height) : Math.random() * prof.height;
        const b = clamp(Math.floor((ly / prof.height) * BINS), 0, BINS - 1);
        const a = chips ? contactAngle + rand(-0.6, 0.6) : Math.random() * Math.PI * 2;
        lx = Math.cos(a) * prof.r[b] * 0.95;
        lz = Math.sin(a) * prof.r[b] * 0.95;
        size = rand(0.012, 0.03);
      }
      let p;
      if (parts) {
        const part = parts.pick();
        p = part.sample(grit);
        size = grit ? rand(0.01, 0.024) : clamp(part.size * rand(0.3, 0.55), 0.014, 0.06);
      } else {
        p = new THREE.Vector3(lx, ly, lz).applyMatrix4(world);
      }
      const s = new THREE.Vector3(size * rand(0.8, 1.2), size * rand(0.65, 1.05), size * rand(0.8, 1.3));
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(0, 6.28), rand(0, 6.28), rand(0, 6.28))).premultiply(pieceQ);
      const out = p.clone().sub(com);
      const outLen = out.length() || 1;
      out.divideScalar(outLen);
      const v = new THREE.Vector3();
      if (inheritVel) v.copy(inheritVel).multiplyScalar(0.7);
      const pw = power * (grit ? 1.5 : 1);
      if (mode === 'burst' || mode === 'chips') {
        v.addScaledVector(dir, pw * rand(0.5, 1.5))
          .addScaledVector(out, pw * rand(0.4, 1.3))
          .addScaledVector(UP, rand(0.4, 1.6) * (grit ? 1.4 : 1));
      } else if (mode === 'split') {
        // cleaved down the middle: each half falls away from the cut
        const sgn = out.dot(side) >= 0 ? 1 : -1;
        v.addScaledVector(side, sgn * pw * rand(0.9, 1.9))
          .addScaledVector(dir, pw * rand(0.1, 0.5))
          .addScaledVector(UP, rand(0.3, 1.1));
      } else if (mode === 'crush') {
        // crushed from above: everything sprays outward low along the board
        const flat = out.clone().setY(0);
        if (flat.lengthSq() < 1e-4) flat.set(Math.random() - 0.5, 0, Math.random() - 0.5);
        flat.normalize();
        v.addScaledVector(flat, pw * rand(1.4, 2.8)).addScaledVector(UP, rand(0.1, 0.7));
        v.y -= pw * 0.6; // driven down into the board first
      } else if (mode === 'topple') {
        // already lying on the board: heavy pieces break apart and roll a little
        v.addScaledVector(out, pw * rand(0.3, 1.0)).addScaledVector(dir, pw * rand(0.1, 0.6)).addScaledVector(UP, rand(0.2, 0.9));
      }
      const w = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(grit ? 30 : rand(6, 16));
      const shade = grit ? rand(0.95, 1.12) : rand(0.86, 1.08);
      const idx = counters[k]++;
      this.meshes[k].setColorAt(idx, tint.setRGB(shade, shade, shade * 0.98));
      this.chunks.push({
        k,
        idx,
        p,
        v,
        q,
        w,
        s,
        r: Math.min(s.x, s.y, s.z) * 0.62,
        big: !grit && size > 0.05,
        bounces: 0,
        sleep: false,
      });
    }
    for (const im of this.meshes) if (im.instanceColor) im.instanceColor.needsUpdate = true;
    this._tmpM = new THREE.Matrix4();
    this._tmpQ = new THREE.Quaternion();
    this._tmpAxis = new THREE.Vector3();
    this._write();
  }

  get active() {
    return this.chunks.some((c) => !c.sleep);
  }

  update(dt) {
    if (dt <= 0) return;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (const c of this.chunks) {
      if (c.sleep) continue;
      for (let n = 0; n < steps; n++) {
        c.v.y -= GRAVITY * h;
        c.p.addScaledVector(c.v, h);
        const wl = c.w.length();
        if (wl > 1e-4) {
          this._tmpQ.setFromAxisAngle(this._tmpAxis.copy(c.w).divideScalar(wl), wl * h);
          c.q.premultiply(this._tmpQ);
        }
        const onBoard = Math.abs(c.p.x) < BOARD_HALF && Math.abs(c.p.z) < BOARD_HALF;
        const floor = (onBoard ? FLOOR_Y : DAIS_Y) + c.r;
        if (c.p.y < floor) {
          c.p.y = floor;
          if (c.v.y < -0.35) {
            const impact = -c.v.y;
            c.v.y = impact * (c.big ? 0.22 : 0.32);
            c.v.x *= 0.7;
            c.v.z *= 0.7;
            c.w.multiplyScalar(0.55);
            c.bounces += 1;
            if (c.big && c.bounces === 1 && this.onRubble) this.onRubble(c.p, impact);
          } else {
            c.v.y = 0;
            const f = Math.max(0, 1 - 7.5 * h);
            c.v.x *= f;
            c.v.z *= f;
            c.w.multiplyScalar(Math.max(0, 1 - 6 * h));
            if (Math.hypot(c.v.x, c.v.z) < 0.03 && c.w.lengthSq() < 0.09) c.sleep = true;
          }
        }
      }
    }
    this._write();
  }

  _write() {
    const dirty = [false, false, false];
    for (const c of this.chunks) {
      this._tmpM.compose(c.p, c.q, c.s);
      this.meshes[c.k].setMatrixAt(c.idx, this._tmpM);
      dirty[c.k] = true;
    }
    this.meshes.forEach((im, k) => {
      if (dirty[k]) im.instanceMatrix.needsUpdate = true;
    });
  }

  /** k in [0,1]: fragments go translucent and sink as the dust settles */
  setFade(k) {
    const f = clamp01(k);
    if (f > 0 && !this.material.transparent) {
      this.material.transparent = true;
      this.material.needsUpdate = true;
    }
    this.material.opacity = 1 - f;
    this.fade = f;
  }

  dispose(later = (fn) => fn()) {
    const meshes = this.meshes;
    const material = this.material;
    for (const im of meshes) this.parent.remove(im);
    later(() => {
      for (const im of meshes) im.dispose();
      material.dispose();
    });
    this.meshes = [];
    this.chunks = [];
  }
}

/* ------------------------------------------------------------------------------------------------
 * Fight choreography. pose(tt) returns the attacker's pose at exchange time tt:
 *   offset  distance along the attack line from the ready position
 *   lift    height off the board
 *   tilt    pitch toward the victim (radians, pivoting on the leading edge of the base)
 *   roll    sideways lean; spin: extra yaw (pirouette)
 * hits: blows landed during the exchange; the last one breaks the victim with `react`.
 * --------------------------------------------------------------------------------------------- */
const STYLES = {
  headbutt: {
    readyDist: 0.8,
    duration: 0.62,
    move: 'hop',
    react: 'burst',
    power: 1.2,
    hits: [{ at: 0.165, kind: 'chip' }, { at: 0.43, kind: 'final' }],
    pose(tt) {
      if (tt < 0.12) { const k = easeOutQuad(tt / 0.12); return { offset: -0.09 * k, tilt: -0.2 * k }; }
      if (tt < 0.17) { const k = easeInQuad((tt - 0.12) / 0.05); return { offset: lerp(-0.09, 0.12, k), tilt: lerp(-0.2, 0.36, k) }; }
      if (tt < 0.3) { const k = easeOutCubic((tt - 0.17) / 0.13); return { offset: lerp(0.12, -0.04, k), tilt: lerp(0.36, -0.08, k) }; }
      if (tt < 0.39) { const k = easeOutQuad((tt - 0.3) / 0.09); return { offset: lerp(-0.04, -0.13, k), tilt: lerp(-0.08, -0.3, k) }; }
      if (tt < 0.435) { const k = easeInQuad((tt - 0.39) / 0.045); return { offset: lerp(-0.13, 0.16, k), tilt: lerp(-0.3, 0.44, k) }; }
      const k = easeOutCubic(clamp01((tt - 0.435) / 0.185));
      return { offset: lerp(0.16, 0.22, k), tilt: lerp(0.44, 0, k) };
    },
  },
  stomp: {
    readyDist: 0.98,
    duration: 0.66,
    move: 'bound',
    react: 'crush',
    power: 1.35,
    landsOnVictim: true,
    hits: [{ at: 0.41, kind: 'final' }],
    pose(tt, eng) {
      const reach = eng.royal ? 0.42 : eng.style.readyDist;
      // the blow lands as the knight's base meets the top of the victim, then drives through it
      const top = eng.royal ? 0.18 : (eng.mesh.userData.height || 0.7) * 0.82;
      if (tt < 0.1) { const k = easeOutQuad(tt / 0.1); return { offset: -0.04 * k, tilt: -0.38 * k }; }
      if (tt < 0.41) {
        const k = (tt - 0.1) / 0.31;
        const arc = 4 * k * (1 - k);
        return { offset: lerp(-0.04, reach, easeInOutCubic(k)), lift: 0.95 * arc + top * k * k, tilt: lerp(-0.38, 0.5, k) };
      }
      if (tt < 0.47) { const k = easeInQuad((tt - 0.41) / 0.06); return { offset: reach, lift: top * (1 - k), tilt: lerp(0.5, 0.16, k) }; }
      const k = clamp01((tt - 0.47) / 0.19);
      return { offset: reach, lift: 0.05 * Math.sin(k * Math.PI) * (1 - k), tilt: 0.16 * (1 - easeOutCubic(k)) };
    },
  },
  cleave: {
    readyDist: 0.8,
    duration: 0.56,
    move: 'glide',
    react: 'split',
    power: 1.1,
    hits: [{ at: 0.265, kind: 'final' }],
    pose(tt) {
      if (tt < 0.2) { const k = easeOutCubic(tt / 0.2); return { offset: -0.06 * k, lift: 0.22 * k, tilt: -0.32 * k }; }
      if (tt < 0.27) { const k = easeInQuad((tt - 0.2) / 0.07); return { offset: lerp(-0.06, 0.1, k), lift: lerp(0.22, 0.02, k), tilt: lerp(-0.32, 0.95, k) }; }
      if (tt < 0.36) return { offset: 0.1, lift: 0.02, tilt: 0.95 };
      const k = easeInOutCubic(clamp01((tt - 0.36) / 0.2));
      return { offset: lerp(0.1, 0.12, k), lift: 0.02 * (1 - k), tilt: lerp(0.95, 0, k) };
    },
  },
  ram: {
    readyDist: 1.3,
    duration: 0.58,
    move: 'slide',
    react: 'launch',
    power: 1.4,
    hits: [{ at: 0.3, kind: 'final' }],
    pose(tt) {
      if (tt < 0.15) { const k = easeOutQuad(tt / 0.15); return { offset: -0.14 * k, tilt: -0.12 * k }; }
      if (tt < 0.3) { const k = easeInQuad((tt - 0.15) / 0.15); return { offset: lerp(-0.14, 0.66, k), tilt: lerp(-0.12, 0.14, k) }; }
      const k = easeOutCubic(clamp01((tt - 0.3) / 0.28));
      return { offset: lerp(0.66, 0.86, k), tilt: lerp(0.14, -0.04, k) * (1 - k) };
    },
  },
  flurry: {
    readyDist: 0.84,
    duration: 0.62,
    move: 'glide',
    react: 'burst',
    power: 1.3,
    hits: [{ at: 0.11, kind: 'chip' }, { at: 0.25, kind: 'chip' }, { at: 0.42, kind: 'final' }],
    pose(tt) {
      // pirouette between strikes, each blow leaning in from alternating sides
      const strikes = [[0.0, 0.11, 1], [0.11, 0.25, -1], [0.25, 0.42, 1]];
      for (const [s, e, sgn] of strikes) {
        if (tt < e) {
          const k = (tt - s) / (e - s);
          const wind = k < 0.6 ? easeOutQuad(k / 0.6) : 1 - easeInQuad((k - 0.6) / 0.4);
          const strike = k < 0.6 ? 0 : easeInQuad((k - 0.6) / 0.4);
          return {
            offset: -0.06 * wind + 0.15 * strike,
            tilt: -0.14 * wind + 0.4 * strike,
            roll: sgn * (0.22 * wind - 0.1 * strike),
            spin: sgn * Math.PI * 2 * easeInOutCubic(clamp01(k / 0.6)),
            lift: 0.05 * Math.sin(k * Math.PI),
          };
        }
      }
      const k = easeOutCubic(clamp01((tt - 0.42) / 0.2));
      return { offset: lerp(0.15, 0.2, k), tilt: 0.4 * (1 - k), roll: 0 };
    },
  },
  crush: {
    readyDist: 0.86,
    duration: 0.66,
    move: 'march',
    react: 'crush',
    power: 1.25,
    hits: [{ at: 0.335, kind: 'final' }],
    pose(tt) {
      if (tt < 0.26) { const k = easeOutCubic(tt / 0.26); return { offset: -0.05 * k, lift: 0.42 * k, tilt: -0.22 * k }; }
      if (tt < 0.34) { const k = easeInQuad((tt - 0.26) / 0.08); return { offset: lerp(-0.05, 0.34, k), lift: lerp(0.42, 0.1, k), tilt: lerp(-0.22, 0.62, k) }; }
      if (tt < 0.42) { const k = easeOutQuad((tt - 0.34) / 0.08); return { offset: 0.34, lift: 0.1 * (1 - k), tilt: lerp(0.62, 0.3, k) }; }
      const k = easeInOutCubic(clamp01((tt - 0.42) / 0.24));
      return { offset: lerp(0.34, 0.4, k), lift: 0, tilt: 0.3 * (1 - k) };
    },
  },
  // Cutting down a blocker on the way to a mating blow: one fast, clean strike
  strike: {
    readyDist: 0.76,
    duration: 0.26,
    move: 'glide',
    react: 'burst',
    power: 1.2,
    hits: [{ at: 0.11, kind: 'final' }],
    pose(tt) {
      if (tt < 0.06) { const k = easeOutQuad(tt / 0.06); return { offset: -0.06 * k, tilt: -0.16 * k }; }
      if (tt < 0.115) { const k = easeInQuad((tt - 0.06) / 0.055); return { offset: lerp(-0.06, 0.16, k), tilt: lerp(-0.16, 0.42, k) }; }
      const k = easeOutCubic(clamp01((tt - 0.115) / 0.145));
      return { offset: lerp(0.16, 0.2, k), tilt: 0.42 * (1 - k) };
    },
  },
};

const STYLE_FOR = { pawn: 'headbutt', knight: 'stomp', bishop: 'cleave', rook: 'ram', queen: 'flurry', king: 'crush' };

// How each attacker travels: step length (board units) and the height of each hop/bound
const MOVES = {
  hop: { stride: 0.3, hop: 0.06, sound: 'tap' },
  bound: { stride: 0.55, hop: 0.17, sound: 'land' },
  march: { stride: 0.38, hop: 0.045, sound: 'tap' },
  slide: { stride: 0, hop: 0, sound: null },
  walk: { stride: 0.32, hop: 0.008, sound: 'step' },
  gallop: { stride: 0.62, hop: 0.02, sound: 'hoof' },
  glide: { stride: 0, hop: 0, sound: null },
};

/* ------------------------------------------------------------------------------------------------
 * The director
 * --------------------------------------------------------------------------------------------- */
export class MarbleDuelDirector {
  constructor(arena, cfg) {
    this.arena = arena;
    this.cfg = cfg;
    this.t = 0;
    this.real = 0;
    this.hitstop = 0;
    this.ramps = [];
    this.events = [];
    this.trauma = 0;
    this.bloom = 0;
    this.focus = 0;
    this.kick = [new Spring(220, 0.42), new Spring(220, 0.42), new Spring(220, 0.42)];
    this.fovPunch = new Spring(260, 0.5);
    this.attacker = cfg.attackerMesh;
    this.attackerType = cfg.attackerType;
    this.isReveal = cfg.signature === 'reveal';
    this.group = new THREE.Group();
    arena.vfxGroup.add(this.group);
    this.shatters = [];
    this.lastRubble = 0;
    this.stride = 0;
    this.lastStep = 0;
    this.yaw = this.attacker.userData.baseYaw ?? 0;
    this.tmpV = new THREE.Vector3();
    this.tmpQ = new THREE.Quaternion();
    this.tmpQ2 = new THREE.Quaternion();
    this.camShot = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
    this.camFrom = { pos: cfg.savedCamPos.clone(), target: cfg.savedTarget.clone(), fov: arena.baseFov };
    this.segmentKey = null;
    this.styles = this._styleTable();
    this._buildTimeline();
  }

  _styleTable() {
    return STYLES;
  }

  _styleFor(e) {
    if (e.style === 'thrust' || e.style === 'charge') {
      // a blocker cut down on the way to the mate: the knight still vaults, others strike
      return this.attackerType === 'knight' && !this.isReveal ? 'stomp' : 'strike';
    }
    if (this.isReveal) return 'flurry';
    return STYLE_FOR[this.cfg.morphTo || this.attackerType] || 'strike';
  }

  _duelFov() {
    const aspect = this.arena.camera.aspect;
    return aspect < 0.95 ? this.arena.baseFov + 4 : this.arena.baseFov - 8;
  }

  _buildTimeline() {
    const cfg = this.cfg;
    const camPos = cfg.savedCamPos;
    let cursor = new THREE.Vector3(cfg.startW.x, 0, cfg.startW.z);
    let t = 0;
    this.engs = cfg.engagements.map((e, idx) => {
      const styleKey = this._styleFor(e);
      const style = this.styles[styleKey];
      const center = new THREE.Vector3(e.center.x, 0, e.center.z);
      const axis = center.clone().sub(cursor);
      axis.y = 0;
      if (axis.lengthSq() < 1e-6) axis.set(0, 0, -1);
      axis.normalize();
      const toCam = new THREE.Vector3(camPos.x - center.x, 0, camPos.z - center.z);
      const perp = new THREE.Vector3(-axis.z, 0, axis.x);
      const side = perp.dot(toCam) >= 0 ? perp : perp.negate();
      const readyPos = center.clone().addScaledVector(axis, -style.readyDist);
      const dist = cursor.distanceTo(readyPos);
      const approachT = clamp(0.24 + 0.07 * dist, 0.28, 0.62) * (style.move === 'slide' ? 0.85 : 1);
      const eng = {
        ...e,
        idx,
        styleKey,
        style,
        fx: style.fx || styleKey,
        center,
        axis,
        side,
        readyPos,
        from: cursor.clone(),
        approach: { start: t, end: t + approachT },
        exchange: { start: t + approachT, end: t + approachT + style.duration },
        broken: false,
        body: null,
        cracks: null,
        crackGrow: 0,
        crackTarget: 0,
        wobble: new Spring(150, 0.32),
        push: new Spring(200, 0.5),
        victimYaw: e.mesh.userData.baseYaw ?? 0,
      };
      eng.finalHit = eng.exchange.start + style.hits[style.hits.length - 1].at;
      e.mesh.position.set(center.x, FLOOR_Y, center.z);
      t = eng.exchange.end;
      const endPose = style.pose(style.duration, eng);
      cursor = readyPos.clone().addScaledVector(axis, endPose.offset || 0);
      if (idx < cfg.engagements.length - 1) t += 0.04;
      return eng;
    });

    for (const eng of this.engs) {
      eng.style.hits.forEach((h, i) => {
        this.events.push({ time: eng.exchange.start + h.at, fn: () => this._hit(eng, h, i) });
      });
      // the air moves just before each blow lands
      for (const h of eng.style.hits) {
        this.events.push({ time: eng.exchange.start + h.at - 0.06, fn: () => this._emit('whoosh') });
      }
      if (eng.style.move === 'slide') this.events.push({ time: eng.approach.start + 0.02, fn: () => this._emit('slide') });
      if (eng.fx === 'ram') this.events.push({ time: eng.exchange.start + 0.15, fn: () => this._emit('slide') });
      if (eng.fx === 'stomp') this.events.push({ time: eng.exchange.start + 0.1, fn: () => this._emit('whoosh') });
    }
    if (cfg.morphTo) {
      this.events.push({ time: this.engs[0].exchange.start - 0.03, fn: () => this._morph() });
    }

    const last = this.engs[this.engs.length - 1];
    const linger = last.royal ? 1.0 : last.fx === 'ram' ? 0.62 : 0.5;
    this.walkFrom = cursor.clone();
    this.finalW = new THREE.Vector3(cfg.finalW.x, 0, cfg.finalW.z);
    const walkDist = cursor.distanceTo(this.finalW);
    const walkStart = Math.max(last.finalHit + linger, last.exchange.end);
    this.walk = { start: walkStart, end: walkStart + Math.max(0.22, clamp(0.16 + 0.2 * walkDist, 0.2, 0.5)) };
    this.settle = { start: this.walk.end, end: this.walk.end + 0.18 };
    this.cameraReturn = { start: this.walk.start, end: Math.max(this.settle.end, this.walk.start + 0.42) };
    this.fadeStart = this.walk.start + 0.1;
    this.endTime = this.cameraReturn.end;

    // Speed ramps: brief freeze on contact (hitstop, in real time), then dramatic slow motion
    // through the killing blow & fracture before easing smoothly back to full speed
    for (const eng of this.engs) {
      const slow = eng.royal ? 0.24 : eng.fx === 'ram' ? 0.26 : 0.22;
      const len = eng.royal ? 0.62 : eng.fx === 'ram' ? 0.38 : 0.3;
      eng.slowMo = { start: eng.finalHit, end: eng.finalHit + len, scale: slow };
      this.ramps.push(eng.slowMo);
    }
    this.motionBlur = 0;
    this.blurDir = new THREE.Vector2(1, 0);
    this.events.sort((a, b) => a.time - b.time);
  }

  _emit(stage) {
    if (!this.cfg.onImpact) return;
    const piece = this.morphed && this.cfg.morphTo ? this.cfg.morphTo : this.attackerType;
    this.cfg.onImpact(stage, piece, Boolean(this.isReveal));
  }

  _contact(eng, height) {
    return this.attacker.position.clone().lerp(eng.mesh.position, 0.5).setY(height);
  }

  _hit(eng, h, i) {
    const a = this.arena;
    const victim = eng.mesh;
    const vh = victim.userData.height || 0.8;
    const p = this._contact(eng, clamp(vh * 0.62, 0.25, 0.8));
    const toAttacker = this.attacker.position.clone().sub(victim.position).setY(0).normalize();
    if (!eng.cracks) eng.cracks = addCracks(victim, toAttacker);
    const dustColor = DUST_COLOR[eng.color] ?? DUST_COLOR.white;

    if (h.kind === 'chip') {
      eng.crackTarget = i === 0 ? 0.38 : 0.68;
      eng.wobble.velocity += 3.4;
      eng.push.velocity += 0.9;
      this.shatters.push(new MarbleShatter(this.group, victim, { mode: 'chips', dir: eng.axis, power: 0.9, contact: p }));
      a.sparks.emit(p, this.tmpV.copy(eng.axis).negate().setY(0.5), 10, { speed: 2.2, spread: 0.8, life: 0.2, width: 0.0045, palette: 'fire' });
      a.dust.emit(p.x, p.y - 0.1, p.z, 4, { spread: 0.08, speed: 0.5, size: 0.22, life: 0.7, rise: 0.15, color: dustColor, opacity: 0.45 });
      a.flashImpactLight(p, 0xfff0d8, 1.6);
      this.hitstop = 0.05;
      this.trauma = Math.min(1, this.trauma + 0.3);
      this.bloom = Math.min(0.8, this.bloom + 0.2);
      this._kickCamera(eng.axis, 0.06);
      this._emit('knock');
      return;
    }

    // Final blow
    eng.crackTarget = 1;
    const heavy = eng.fx === 'ram' || eng.fx === 'crush' || eng.fx === 'stomp' || eng.royal;
    a.fx.spawnFlash(p, { size: heavy ? 0.75 : 0.55, life: 0.08 });
    a.flashImpactLight(p, eng.fx === 'cleave' ? 0xbcd4ff : 0xffe2b0, heavy ? 3.8 : 3.0);
    a.sparks.emit(p, this.tmpV.copy(eng.axis).setY(0.35), heavy ? 26 : 18, {
      speed: 3.2, spread: 0.9, up: 0.6, life: 0.32, width: 0.005, palette: this.attackerType === 'queen' || this.isReveal || this.attackerType === 'king' ? 'gold' : 'fire',
    });
    this.hitstop = heavy ? 0.1 : 0.08;
    this.trauma = Math.min(1, this.trauma + (heavy ? 0.8 : 0.62));
    this.bloom = Math.min(1.2, this.bloom + 0.55);
    this.motionBlur = Math.max(this.motionBlur, heavy ? 0.72 : 0.55);
    this.fovPunch.velocity -= heavy ? 50 : 36;
    this._kickCamera(eng.axis, heavy ? 0.16 : 0.12);
    this._emit('crack');
    this._signatureFx(eng, p);

    if (eng.royal) {
      this._startTopple(eng);
      return;
    }
    if (eng.style.react === 'launch') {
      this._launch(eng);
      return;
    }
    // the fractures race across the stone for a split second, then it gives way
    this.events.push({ time: this.t + (eng.style.crackDelay ?? 0.028), fn: () => this._break(eng, eng.style.react, eng.style.power) });
    this.events.sort((x, y) => x.time - y.time);
  }

  _signatureFx(eng, p) {
    const a = this.arena;
    const m = eng.mesh.position;
    switch (eng.fx) {
      case 'cleave':
        a.fx.spawnLightRing(m.x, m.z, { to: 1.6, life: 0.6 });
        a.fx.spawnLightRing(m.x, m.z, { to: 0.8, life: 0.35, width: 0.14, color: [2.2, 2.4, 2.8] });
        a.fx.spawnDecal(m.x, m.z, 'scorch', { size: 1.0, opacity: 0.75 });
        a.sparks.emit(new THREE.Vector3(m.x, 0.15, m.z), UP, 36, { speed: 0.8, spread: 1.4, up: 1.0, life: 1.4, palette: 'holy', gravity: -0.06, drag: 2.2, width: 0.006 });
        this.bloom = Math.min(1.5, this.bloom + 0.5);
        this._emit('smite');
        break;
      case 'ram':
        a.fx.spawnDecal(p.x - eng.axis.x * 0.2, p.z - eng.axis.z * 0.2, 'skid', { size: 1.1, rotation: Math.atan2(-eng.axis.z, eng.axis.x), opacity: 0.7 });
        a.dust.emit(this.attacker.position.x, 0.03, this.attacker.position.z, 12, { spread: 0.3, speed: 1.5, size: 0.42, life: 1.0, dir: eng.axis });
        this.fovPunch.velocity -= 16;
        // Knight's lance shatters with wood splinters; Rook's hammer lands like a quake
        this._emit(this.attackerType === 'knight' ? 'splinter' : 'quake');
        break;
      case 'stomp':
      case 'crush':
        a.fx.spawnDecal(m.x, m.z, 'crack', { size: 1.25 });
        for (let i = 0; i < 12; i++) {
          const ang = (i / 12) * Math.PI * 2;
          a.dust.emit(m.x + Math.cos(ang) * 0.18, 0.03, m.z + Math.sin(ang) * 0.18, 1, {
            spread: 0.04, speed: 1.7, size: 0.38, life: 1.0, color: DUST_COLOR[eng.color], dir: new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang)),
          });
        }
        this._emit(eng.fx === 'crush' ? 'execute' : 'quake');
        break;
      default:
        a.fx.spawnDecal(m.x, m.z, 'crack', { size: 0.8, opacity: 0.6 });
    }
  }

  _break(eng, mode, power, inheritVel = null) {
    if (eng.broken) return;
    eng.broken = true;
    const victim = eng.mesh;
    const a = this.arena;
    victim.updateWorldMatrix(true, true);
    const shatter = new MarbleShatter(this.group, victim, {
      mode,
      dir: eng.axis,
      power,
      inheritVel,
      onRubble: (at, speed) => this._rubble(at, speed),
    });
    this.shatters.push(shatter);
    victim.visible = false;
    this._onBreak(eng);
    const c = victim.position;
    const vh = victim.userData.height || 0.8;
    const dustColor = DUST_COLOR[eng.color] ?? DUST_COLOR.white;
    // the stone turns to powder where it broke: a billowing cloud that hangs, then settles
    a.dust.emit(c.x, vh * 0.45, c.z, 16, { spread: 0.25, speed: 0.9, size: 0.55, life: 1.6, rise: 0.25, color: dustColor, opacity: 0.6, dir: eng.axis });
    a.dust.emit(c.x, 0.05, c.z, 8, { spread: 0.3, speed: 1.3, size: 0.4, life: 1.2, rise: 0.08, color: dustColor, opacity: 0.5 });
    this._emit(eng.royal ? 'royal-shatter' : 'shatter');
    this.trauma = Math.min(1, this.trauma + 0.2);
  }

  _onBreak() {}

  _rubble(at, speed) {
    if (this.real - this.lastRubble < 0.045 || speed < 0.9) return;
    this.lastRubble = this.real;
    this._emit('rubble');
  }

  /* Rook: the victim is thrown, tumbling end over end, and smashes where it lands */
  _launch(eng) {
    const k = new THREE.Vector3().crossVectors(UP, eng.axis).normalize();
    eng.body = {
      kind: 'fly',
      v: eng.axis.clone().multiplyScalar(1.75).setY(1.7),
      w: k.multiplyScalar(8.5),
      q: eng.mesh.quaternion.clone(),
    };
    eng.crackTarget = 1;
  }

  /* King: tips over its own base edge, falls in slow motion and breaks against the board */
  _startTopple(eng) {
    const h = eng.mesh.userData.height || 1.1;
    eng.body = {
      kind: 'topple',
      theta: 0.08,
      omega: 2.2,
      k: (3 * GRAVITY) / (2 * h),
      R: 0.26,
      base: eng.mesh.position.clone().setY(FLOOR_Y),
      yawQ: eng.mesh.quaternion.clone(),
    };
    eng.crackTarget = 1;
    this._emit('tip');
  }

  _updateBody(eng, dt) {
    const b = eng.body;
    const m = eng.mesh;
    if (!b || eng.broken) return;
    if (b.kind === 'fly') {
      const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        b.v.y -= GRAVITY * h;
        m.position.addScaledVector(b.v, h);
        const wl = b.w.length();
        this.tmpQ.setFromAxisAngle(this.tmpV.copy(b.w).divideScalar(wl), wl * h);
        m.quaternion.premultiply(this.tmpQ);
        // the top or bottom touching the board: find the lowest point of the tumbling column
        const top = this.tmpV.set(0, m.userData.height || 0.8, 0).applyQuaternion(m.quaternion).add(m.position);
        const lowest = Math.min(top.y, m.position.y);
        if (b.v.y < 0 && lowest <= FLOOR_Y + 0.02) {
          this._break(eng, 'burst', 0.9, b.v.clone().multiplyScalar(0.6));
          this.trauma = Math.min(1, this.trauma + 0.35);
          this.arena.dust.emit(m.position.x, 0.03, m.position.z, 10, { spread: 0.4, speed: 1.4, size: 0.45, life: 1.2, color: DUST_COLOR[eng.color] });
          this._emit('land');
          return;
        }
      }
      return;
    }
    if (b.kind === 'topple') {
      const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        b.omega += b.k * Math.sin(b.theta) * h;
        b.theta += b.omega * h;
      }
      const landed = b.theta >= Math.PI / 2 - 0.12;
      b.theta = Math.min(b.theta, Math.PI / 2 - 0.12);
      // rotate about the far edge of the base, away from the attacker
      const kAxis = this.tmpV.crossVectors(UP, eng.axis).normalize();
      const tilt = this.tmpQ.setFromAxisAngle(kAxis, b.theta);
      const pivot = b.base.clone().addScaledVector(eng.axis, b.R);
      const off = b.base.clone().sub(pivot).applyQuaternion(tilt);
      m.position.copy(pivot).add(off);
      m.quaternion.copy(tilt).multiply(b.yawQ);
      if (landed) {
        this._break(eng, 'topple', 0.8, eng.axis.clone().multiplyScalar(b.omega * 0.25));
        this.arena.dust.emit(m.position.x + eng.axis.x * 0.4, 0.03, m.position.z + eng.axis.z * 0.4, 14, {
          spread: 0.6, speed: 1.1, size: 0.5, life: 1.4, rise: 0.2, color: DUST_COLOR[eng.color],
        });
        this.trauma = Math.min(1, this.trauma + 0.5);
        this.fovPunch.velocity -= 30;
        this._kickCamera(eng.axis, 0.14);
        this._emit('crown');
      }
    }
  }

  _kickCamera(axis, amount) {
    this.kick[0].velocity += axis.x * amount * 26;
    this.kick[1].velocity -= amount * 9;
    this.kick[2].velocity += axis.z * amount * 26;
  }

  _morph() {
    if (!this.cfg.morphTo || this.morphed) return;
    this.morphed = true;
    const next = this.cfg.morph(this.attacker, this.cfg.morphTo);
    if (next) {
      this.attacker = next;
      this.trauma = Math.min(1, this.trauma + 0.35);
      this.bloom = Math.min(2.0, this.bloom + 1.0);
    }
  }

  _timeScale(realDt) {
    if (this.hitstop > 0) {
      this.hitstop -= realDt;
      return 0.03;
    }
    for (const r of this.ramps) {
      if (this.t >= r.start && this.t < r.end) {
        // ease out of slow motion over the last third of the ramp
        const k = (this.t - r.start) / (r.end - r.start);
        return k < 0.66 ? r.scale : lerp(r.scale, 1, easeInQuad((k - 0.66) / 0.34));
      }
    }
    return 1;
  }

  update(realDt) {
    const scale = this._timeScale(realDt);
    const dt = realDt * scale;
    this.t += dt;
    this.real += realDt;

    while (this.events.length && this.events[0].time <= this.t) this.events.shift().fn();

    this._poseAttacker(dt);
    this._poseVictims(dt);
    for (const s of this.shatters) s.update(dt);
    if (this.t > this.fadeStart) {
      const k = clamp01((this.t - this.fadeStart) / 0.5);
      for (const s of this.shatters) s.setFade(k);
    }
    this._updateCamera(realDt);

    this.trauma = Math.max(0, this.trauma - realDt * 1.6);
    this.bloom = Math.max(0, this.bloom - realDt * 3.0);
    this.motionBlur = Math.max(0, this.motionBlur - realDt * 4.8);
    const fadeIn = clamp01(this.t / 0.2);
    const fadeOut = 1 - clamp01((this.t - this.cameraReturn.start) / (this.cameraReturn.end - this.cameraReturn.start));
    this.focus = Math.min(fadeIn, fadeOut);

    const debrisGone = this.shatters.every((s) => s.fade >= 1);
    const done = this.t >= this.endTime && debrisGone;
    const seg = this._segment();
    const center = (seg.eng || this.engs[this.engs.length - 1]).center;
    return {
      done,
      timeScale: scale,
      focus: this.focus,
      center,
      impact: this.trauma,
      bloom: 0.16 * this.focus + this.bloom * 0.42,
      motionBlur: this.motionBlur * this.focus,
      blurDir: this.blurDir,
    };
  }

  meshes() {
    return [this.attacker, ...this.engs.map((e) => e.mesh)];
  }

  dispose() {
    const later = (fn) => (this.arena.deferDispose ? this.arena.deferDispose(fn) : fn());
    for (const s of this.shatters) s.dispose(later);
    this.shatters = [];
    for (const e of this.engs) {
      if (e.cracks) {
        const mat = e.cracks.material;
        for (const o of e.cracks.overlays) o.parent?.remove(o);
        releaseCrackMaterial(mat);
        e.cracks = null;
      }
    }
    this.arena.vfxGroup.remove(this.group);
  }

  _segment() {
    for (const eng of this.engs) {
      if (this.t < eng.approach.end) return { kind: 'approach', eng };
      if (this.t < eng.exchange.end) return { kind: 'exchange', eng };
    }
    if (this.t < this.walk.start) return { kind: 'hold', eng: this.engs[this.engs.length - 1] };
    if (this.t < this.walk.end) return { kind: 'walk' };
    return { kind: 'settle' };
  }

  /* Rigid pose: pitch pivots on the leading (or trailing) edge of the base, like a real solid */
  _applyPose(m, x, z, lift, yaw, tilt, roll, axis) {
    const k = this.tmpV.crossVectors(UP, axis).normalize();
    const qT = this.tmpQ.setFromAxisAngle(k, tilt);
    if (roll) qT.premultiply(this.tmpQ2.setFromAxisAngle(axis, roll));
    const base = new THREE.Vector3(x, FLOOR_Y + Math.max(0, lift), z);
    const R = 0.24 * Math.sign(tilt);
    const pivot = base.clone().addScaledVector(axis, R);
    const off = base.clone().sub(pivot).applyQuaternion(qT);
    m.position.copy(pivot).add(off);
    m.quaternion.setFromAxisAngle(UP, yaw).premultiply(qT);
  }

  _faceYaw(target, dt, rate = 10) {
    let d = target - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * rate);
    return this.yaw;
  }

  _poseAttacker(dt) {
    const seg = this._segment();
    const m = this.attacker;
    let x = m.position.x;
    let z = m.position.z;
    let lift = 0;
    let tilt = 0;
    let roll = 0;
    let spin = 0;
    let axis = seg.eng ? seg.eng.axis : this.lastAxis || new THREE.Vector3(0, 0, -1);
    let yawTarget = Math.atan2(axis.x, axis.z);
    const prevX = x;
    const prevZ = z;

    if (seg.kind === 'approach') {
      const eng = seg.eng;
      const u = clamp01((this.t - eng.approach.start) / (eng.approach.end - eng.approach.start));
      const s = eng.style.move === 'slide' ? easeInQuad(u) * 0.6 + easeInOutCubic(u) * 0.4 : easeInOutCubic(u);
      x = eng.from.x + (eng.readyPos.x - eng.from.x) * s;
      z = eng.from.z + (eng.readyPos.z - eng.from.z) * s;
      const accel = Math.sin(u * Math.PI);
      tilt = (eng.style.move === 'slide' ? 0.1 : 0.06) * accel;
      if (eng.style.move === 'glide') lift = 0.04 * Math.sin(u * Math.PI);
    } else if (seg.kind === 'exchange' || seg.kind === 'hold') {
      const eng = seg.eng;
      const tt = seg.kind === 'exchange' ? this.t - eng.exchange.start : eng.style.duration;
      const pose = eng.style.pose(tt, eng);
      x = eng.readyPos.x + eng.axis.x * (pose.offset || 0);
      z = eng.readyPos.z + eng.axis.z * (pose.offset || 0);
      lift = pose.lift || 0;
      tilt = pose.tilt || 0;
      roll = pose.roll || 0;
      spin = pose.spin || 0;
    } else if (seg.kind === 'walk') {
      const u = easeInOutCubic(clamp01((this.t - this.walk.start) / (this.walk.end - this.walk.start)));
      x = this.walkFrom.x + (this.finalW.x - this.walkFrom.x) * u;
      z = this.walkFrom.z + (this.finalW.z - this.walkFrom.z) * u;
      const d = this.tmpV.set(this.finalW.x - this.walkFrom.x, 0, this.finalW.z - this.walkFrom.z);
      if (d.lengthSq() > 1e-4) {
        axis = d.clone().normalize();
        yawTarget = Math.atan2(axis.x, axis.z);
      }
      tilt = 0.05 * Math.sin(u * Math.PI);
    } else {
      x = this.finalW.x;
      z = this.finalW.z;
      yawTarget = m.userData.baseYaw ?? 0;
    }
    this.lastAxis = axis;

    // Footwork: hops and bounds with a knock on every landing
    const moving = seg.kind === 'approach' || seg.kind === 'walk';
    const style = seg.eng ? seg.eng.style : this.engs[this.engs.length - 1].style;
    const mv = MOVES[style.move] || MOVES.glide;
    if (moving && mv.stride > 0) {
      const moved = Math.hypot(x - prevX, z - prevZ);
      const before = Math.floor(this.stride / Math.PI);
      this.stride += (moved / mv.stride) * Math.PI;
      if (Math.floor(this.stride / Math.PI) !== before) {
        this.arena.dust.emit(x, 0.03, z, style.move === 'bound' ? 4 : 1, { spread: 0.14, speed: 0.6, size: 0.22, life: 0.6, opacity: 0.35 });
        if (mv.sound) this._emit(mv.sound);
        if (style.move === 'bound') this.trauma = Math.min(1, this.trauma + 0.08);
      }
      lift += Math.abs(Math.sin(this.stride)) * mv.hop;
      if (style.move === 'bound') tilt += Math.cos(this.stride) * 0.16;
    } else if (moving && style.move === 'slide') {
      this.slideDust = (this.slideDust || 0) + dt;
      if (this.slideDust > 0.05) {
        this.slideDust = 0;
        this.arena.dust.emit(x, 0.03, z, 1, { spread: 0.18, speed: 0.4, size: 0.26, life: 0.7, opacity: 0.4, dir: this.tmpV.copy(axis).negate() });
      }
    }

    const yaw = this._faceYaw(yawTarget, dt, seg.kind === 'settle' ? 6 : 12) + spin;
    this._applyPose(m, x, z, lift, yaw, tilt, roll, axis);
  }

  _poseVictims(dt) {
    for (const eng of this.engs) {
      const m = eng.mesh;
      if (eng.cracks) {
        eng.crackGrow += (eng.crackTarget - eng.crackGrow) * Math.min(1, dt * 40);
        eng.cracks.material.uniforms.uGrow.value = eng.crackGrow;
      }
      if (eng.broken) continue;
      if (eng.body) {
        this._updateBody(eng, dt);
        continue;
      }
      // turn to face the threat as it closes in; rock back when struck
      const closing = clamp01((this.t - (eng.approach.end - 0.25)) / 0.25);
      const toward = Math.atan2(-eng.axis.x, -eng.axis.z);
      let d = toward - eng.victimYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      eng.victimYaw += d * Math.min(1, dt * 6 * closing);
      const wob = eng.wobble.update(0, dt);
      const push = eng.push.update(0, dt);
      const x = eng.center.x + eng.axis.x * push * 0.05;
      const z = eng.center.z + eng.axis.z * push * 0.05;
      const k = this.tmpV.crossVectors(UP, eng.axis).normalize();
      const tilt = clamp(wob * 0.1, -0.25, 0.25);
      const qT = this.tmpQ.setFromAxisAngle(k, tilt);
      const base = new THREE.Vector3(x, FLOOR_Y, z);
      const pivot = base.clone().addScaledVector(eng.axis, 0.24 * Math.sign(tilt || 1));
      m.position.copy(pivot).add(base.sub(pivot).applyQuaternion(qT));
      m.quaternion.setFromAxisAngle(UP, eng.victimYaw).premultiply(qT);
    }
  }

  _profileShot(eng, out) {
    const aspect = Math.max(0.3, this.arena.camera.aspect);
    const fov = THREE.MathUtils.degToRad(this._duelFov());
    const s = eng.fx;
    const halfSpan = s === 'ram' ? 1.95 : s === 'stomp' ? 1.75 : eng.royal ? 1.8 : 1.5;
    const dist = clamp(halfSpan / (Math.tan(fov / 2) * aspect), 2.3, 6.0);
    // a toppling King falls away from the blow: frame where he will land, not where he stood
    const reach = eng.royal ? 0.9 : s === 'ram' ? 1.0 : 0.15;
    const midX = (eng.readyPos.x + eng.center.x) / 2 + eng.axis.x * reach * 0.5;
    const midZ = (eng.readyPos.z + eng.center.z) / 2 + eng.axis.z * reach * 0.5;
    const height = s === 'stomp' || s === 'crush' ? 0.95 : 0.7;
    out.pos.set(midX + eng.side.x * dist - eng.axis.x * 0.25, height, midZ + eng.side.z * dist - eng.axis.z * 0.25);
    out.target.set(midX, s === 'stomp' ? 0.48 : 0.36, midZ);
    return out;
  }

  _updateCamera(realDt) {
    const arena = this.arena;
    const seg = this._segment();
    const key = seg.kind === 'approach' ? `a${seg.eng.idx}` : seg.kind === 'walk' || seg.kind === 'settle' ? 'return' : `x${seg.eng ? seg.eng.idx : 0}`;
    if (key !== this.segmentKey) {
      this.segmentKey = key;
      this.camFrom = { pos: arena.camera.position.clone().sub(this.lastShake || this.tmpV.set(0, 0, 0)), target: arena.controls.target.clone(), fov: arena.camera.fov };
    }
    const pos = new THREE.Vector3();
    const target = new THREE.Vector3();
    let fov = this._duelFov();

    if (seg.kind === 'approach') {
      const eng = seg.eng;
      this._profileShot(eng, this.camShot);
      const u = easeInOutCubic(clamp01((this.t - eng.approach.start) / (eng.approach.end - eng.approach.start)));
      pos.lerpVectors(this.camFrom.pos, this.camShot.pos, u);
      target.lerpVectors(this.camFrom.target, this.camShot.target, u);
      // keep the travelling attacker in the frame as the camera swings in
      target.lerp(this.tmpV.copy(this.attacker.position).setY(0.4), 0.25 * (1 - u));
      fov = this.camFrom.fov + (fov - this.camFrom.fov) * u;
    } else if (seg.kind === 'exchange' || seg.kind === 'hold') {
      const eng = seg.eng;
      this._profileShot(eng, this.camShot);
      const span = this.walk.start - eng.exchange.start;
      const k = clamp01((this.t - eng.exchange.start) / Math.max(0.1, span));
      pos.copy(this.camShot.pos).lerp(this.camShot.target, 0.14 * k);
      target.copy(this.camShot.target);
      const settle = easeOutCubic(clamp01((this.t - eng.exchange.start) / 0.12));
      pos.lerpVectors(this.camFrom.pos, pos, settle);
      target.lerpVectors(this.camFrom.target, target, settle);
      // through the slow-motion killing blow: tight camera push-in + subtle orbit around the impact
      if (this.t > eng.finalHit) {
        const o = easeInOutCubic(clamp01((this.t - eng.finalHit) / 0.55));
        const ang = 0.32 * o * (eng.side.dot(this.tmpV.crossVectors(UP, eng.axis)) > 0 ? 1 : -1);
        const rel = pos.clone().sub(target).applyAxisAngle(UP, ang);
        pos.copy(target).add(rel);
        const pushPhase = clamp01((this.t - eng.finalHit) / (eng.royal ? 0.65 : 0.45));
        const pushEase = Math.sin(pushPhase * Math.PI * 0.5);
        pos.lerp(target, (eng.royal ? 0.26 : 0.18) * pushEase);
        fov -= (eng.royal ? 4.5 : 3.0) * pushEase;
        pos.y -= 0.1 * o;
        if (eng.body && eng.body.kind === 'fly' && !eng.broken) target.lerp(eng.mesh.position, 0.35);
      }
      if (eng.royal && eng.body) pos.y -= 0.12 * clamp01((this.t - eng.finalHit) / 0.5);
    } else {
      const span = this.cameraReturn.end - this.cameraReturn.start;
      const u = easeInOutCubic(clamp01((this.t - this.cameraReturn.start) / span));
      pos.lerpVectors(this.camFrom.pos, this.cfg.savedCamPos, u);
      target.lerpVectors(this.camFrom.target, this.cfg.savedTarget, u);
      fov = this.camFrom.fov + (arena.baseFov - this.camFrom.fov) * u;
    }

    const tt = this.real;
    const sway = this.focus;
    const kx = this.kick[0].update(0, realDt);
    const ky = this.kick[1].update(0, realDt);
    const kz = this.kick[2].update(0, realDt);
    const shake = this.trauma * this.trauma;
    const shakeOffset = new THREE.Vector3(
      smoothNoise(tt * 26, 1) * 0.05 * shake + smoothNoise(tt * 1.6, 7) * 0.016 * sway + kx,
      smoothNoise(tt * 29, 2) * 0.04 * shake + smoothNoise(tt * 1.2, 8) * 0.01 * sway + ky,
      smoothNoise(tt * 23, 3) * 0.05 * shake + smoothNoise(tt * 1.4, 9) * 0.016 * sway + kz,
    );
    this.lastShake = shakeOffset.clone();
    arena.camera.position.copy(pos).add(shakeOffset);
    arena.controls.target.copy(target).addScaledVector(shakeOffset, 0.45);
    const finalFov = fov + this.fovPunch.update(0, realDt);
    if (Math.abs(arena.camera.fov - finalFov) > 0.01) {
      arena.camera.fov = finalFov;
      arena.camera.updateProjectionMatrix();
    }
  }
}

/* Shader warm-up: one break, one fading break and one crack overlay, parked under the board. */
export function stageMarbleWarmup(parent, piece) {
  const cracks = addCracks(piece, new THREE.Vector3(0, 0, 1));
  const a = new MarbleShatter(parent, piece, { mode: 'burst' });
  const b = new MarbleShatter(parent, piece, { mode: 'chips' });
  b.setFade(0.5);
  return {
    dispose() {
      a.dispose();
      b.dispose();
      for (const o of cracks.overlays) o.parent?.remove(o);
      releaseCrackMaterial(cracks.material);
    },
  };
}
