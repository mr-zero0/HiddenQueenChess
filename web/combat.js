/**
 * Realistic, fast-paced duel system for Hidden Queen Chess.
 *
 * Design rules that make the fights read as real instead of animated:
 * - Short hit-stops (freeze frames) on contact instead of long slow motion.
 * - Bodies have mass: lean is a damped spring, the loser topples as a rigid body under gravity,
 *   slides from the blow's momentum, hits the floor and bounces.
 * - Light does the work: HDR sparks with motion-blur streaks, a contact flash, soft dust.
 * - The camera behaves like an operator: low profile shot, kick along the blow, decaying trauma shake.
 *
 * World scale: one board square = 1 unit, a warrior is about 1.1 units (~1.8 m), so 1 unit ~ 1.6 m.
 */
import * as THREE from 'three';

const GRAVITY = 6.0; // 9.8 m/s^2 expressed in board units
const FLOOR_Y = 0.012;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => clamp(v, 0, 1);
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutQuad = (t) => 1 - (1 - t) * (1 - t);

// Continuous pseudo-noise in about [-1, 1]. Sums of incommensurate sines give smooth handheld
// sway and shake without the per-frame white-noise jitter that reads as "fake".
export function smoothNoise(t, seed = 0) {
  return (
    Math.sin(t * 1.0 + seed * 1.7) * 0.5 +
    Math.sin(t * 2.31 + seed * 3.1) * 0.3 +
    Math.sin(t * 5.17 + seed * 5.3) * 0.2
  );
}

export class Spring {
  constructor(stiffness = 160, dampingRatio = 0.6, value = 0) {
    this.k = stiffness;
    this.zeta = dampingRatio;
    this.value = value;
    this.velocity = 0;
  }

  update(target, dt) {
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    const c = 2 * Math.sqrt(this.k) * this.zeta;
    for (let i = 0; i < steps; i++) {
      const a = this.k * (target - this.value) - c * this.velocity;
      this.velocity += a * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }
}

function canvasTexture(size, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  draw(canvas.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDustTexture() {
  return canvasTexture(128, (ctx, s) => {
    // Several overlapping soft blobs give an irregular, smoky puff instead of a perfect disc
    for (let i = 0; i < 9; i++) {
      const x = s * (0.32 + Math.random() * 0.36);
      const y = s * (0.32 + Math.random() * 0.36);
      const r = s * (0.18 + Math.random() * 0.2);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.42)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.16)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
    }
  });
}

function createGlowTexture() {
  return canvasTexture(128, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.18, 'rgba(255,255,255,0.65)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.12)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
}

// Floor scars, drawn once and reused: radial stone fracture, soot/scorch ring, hoof/lance skid gouges
function jaggedLine(ctx, x0, y0, angle, length, width, depth) {
  let x = x0;
  let y = y0;
  let a = angle;
  const steps = 7;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (let i = 0; i < steps; i++) {
    a += (Math.random() - 0.5) * 0.7;
    x += Math.cos(a) * (length / steps);
    y += Math.sin(a) * (length / steps);
    ctx.lineTo(x, y);
    if (depth > 0 && Math.random() < 0.35) {
      ctx.stroke();
      jaggedLine(ctx, x, y, a + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.6), length * 0.45, width * 0.6, depth - 1);
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x, y);
    }
  }
  ctx.stroke();
}

const DECAL_DRAW = {
  crack(ctx, s) {
    const c = s / 2;
    const pit = ctx.createRadialGradient(c, c, 0, c, c, s * 0.2);
    pit.addColorStop(0, 'rgba(12,10,8,0.85)');
    pit.addColorStop(0.6, 'rgba(30,26,22,0.45)');
    pit.addColorStop(1, 'rgba(30,26,22,0)');
    ctx.fillStyle = pit;
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(14,11,9,0.92)';
    ctx.lineCap = 'round';
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
      jaggedLine(ctx, c, c, a, s * (0.28 + Math.random() * 0.18), s * 0.012, 2);
    }
    // Lighter chipped rim catching light along the fracture
    ctx.strokeStyle = 'rgba(210,200,185,0.25)';
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * Math.PI * 2;
      jaggedLine(ctx, c + Math.cos(a) * 4, c + Math.sin(a) * 4, a, s * 0.2, s * 0.005, 0);
    }
  },
  scorch(ctx, s) {
    const c = s / 2;
    const g = ctx.createRadialGradient(c, c, s * 0.08, c, c, s * 0.48);
    g.addColorStop(0, 'rgba(20,18,16,0.15)');
    g.addColorStop(0.55, 'rgba(14,12,10,0.7)');
    g.addColorStop(0.72, 'rgba(10,9,8,0.5)');
    g.addColorStop(1, 'rgba(10,9,8,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    // Soot streaks radiating out from the blast
    ctx.strokeStyle = 'rgba(8,7,6,0.35)';
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const r0 = s * (0.18 + Math.random() * 0.12);
      ctx.lineWidth = 1 + Math.random() * 2;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
      ctx.lineTo(c + Math.cos(a) * s * 0.47, c + Math.sin(a) * s * 0.47);
      ctx.stroke();
    }
  },
  skid(ctx, s) {
    // Gouges along +x: long, tapering, slightly wavering scrapes
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const y = s * (0.38 + Math.random() * 0.24);
      ctx.strokeStyle = `rgba(14,11,9,${0.4 + Math.random() * 0.4})`;
      ctx.lineWidth = s * (0.006 + Math.random() * 0.014);
      ctx.beginPath();
      ctx.moveTo(s * 0.05, y);
      for (let x = 0.05; x <= 0.95; x += 0.1) ctx.lineTo(s * x, y + (Math.random() - 0.5) * s * 0.02);
      ctx.stroke();
    }
    const g = ctx.createLinearGradient(0, 0, s, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.7, 'rgba(60,50,40,0.25)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, s * 0.35, s, s * 0.3);
  },
};
const decalTextures = {};
function decalTexture(kind) {
  if (!decalTextures[kind]) decalTextures[kind] = canvasTexture(256, DECAL_DRAW[kind]);
  return decalTextures[kind];
}

let shardGeometries = null;
function getShardGeometries() {
  if (!shardGeometries) {
    shardGeometries = {
      wood: [0.05, 0.08, 0.12, 0.16].map((l) => new THREE.BoxGeometry(0.011, l, 0.008)),
      stone: [0.018, 0.026, 0.036].map((r) => new THREE.DodecahedronGeometry(r, 0)),
    };
  }
  return shardGeometries;
}

/* ------------------------------------------------------------------------------------------------
 * Sparks: hot metal fragments rendered as camera-facing streaks stretched along their velocity
 * (per-particle motion blur), cooling from white-yellow to deep orange, bouncing off the stone.
 * --------------------------------------------------------------------------------------------- */
const SPARK_VERTEX = /* glsl */ `
  attribute vec3 aHead;
  attribute vec3 aTail;
  attribute vec4 aColor;
  attribute float aWidth;
  varying vec4 vColor;
  varying float vAcross;
  varying float vAlong;
  void main() {
    vec4 head = modelViewMatrix * vec4(aHead, 1.0);
    vec4 tail = modelViewMatrix * vec4(aTail, 1.0);
    vec2 d = head.xy - tail.xy;
    float len = length(d);
    vec2 dir = len > 1e-5 ? d / len : vec2(1.0, 0.0);
    vec2 n = vec2(-dir.y, dir.x);
    vec4 mv = mix(tail, head, position.x);
    mv.xy += n * position.y * aWidth * mix(0.65, 1.0, position.x);
    mv.xy += dir * (position.x - 0.5) * aWidth * 1.6;
    vColor = aColor;
    vAcross = position.y;
    vAlong = position.x;
    gl_Position = projectionMatrix * mv;
  }
`;

const SPARK_FRAGMENT = /* glsl */ `
  varying vec4 vColor;
  varying float vAcross;
  varying float vAlong;
  void main() {
    float core = 1.0 - abs(vAcross);
    // Hot head, fading smear behind it (shutter blur of a tiny glowing fragment)
    float along = mix(0.12, 1.0, vAlong * vAlong);
    gl_FragColor = vec4(vColor.rgb, vColor.a * core * core * along);
    #include <colorspace_fragment>
  }
`;

const PALETTES = { fire: 0, gold: 1, holy: 2 };

export class SparkSystem {
  constructor(scene, max = 420) {
    this.max = max;
    this.count = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.width = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.palette = new Uint8Array(max);

    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.aHead = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aTail = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aWidth = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aHead', this.aHead);
    geo.setAttribute('aTail', this.aTail);
    geo.setAttribute('aColor', this.aColor);
    geo.setAttribute('aWidth', this.aWidth);
    geo.instanceCount = 0;
    this.geometry = geo;

    const mat = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERTEX,
      fragmentShader: SPARK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    scene.add(this.mesh);
  }

  // palette: 'fire' (hot steel), 'gold' (gilded/royal metal), 'holy' (cold blue-white light motes)
  emit(origin, dir, count, { speed = 3.2, spread = 0.75, up = 0.55, life = 0.38, width = 0.0055, gravity = 1, drag = 1.6, palette = 'fire' } = {}) {
    const pal = PALETTES[palette] ?? 0;
    for (let n = 0; n < count && this.count < this.max; n++) {
      const i = this.count++;
      // Random direction in a cone around `dir`, biased upward like real grinding sparks
      const rx = dir.x + (Math.random() * 2 - 1) * spread;
      const ry = dir.y + up * Math.random() + (Math.random() * 2 - 1) * spread * 0.6;
      const rz = dir.z + (Math.random() * 2 - 1) * spread;
      const len = Math.hypot(rx, ry, rz) || 1;
      const sp = speed * (0.35 + Math.random() * 0.9);
      this.pos[i * 3] = origin.x;
      this.pos[i * 3 + 1] = origin.y;
      this.pos[i * 3 + 2] = origin.z;
      this.vel[i * 3] = (rx / len) * sp;
      this.vel[i * 3 + 1] = (ry / len) * sp;
      this.vel[i * 3 + 2] = (rz / len) * sp;
      this.maxLife[i] = life * (0.45 + Math.random() * 0.85);
      this.life[i] = this.maxLife[i];
      this.width[i] = width * (0.6 + Math.random() * 0.7);
      this.grav[i] = gravity;
      this.drag[i] = drag;
      this.palette[i] = pal;
    }
  }

  clear() {
    this.count = 0;
    this.geometry.instanceCount = 0;
  }

  update(dt) {
    if (this.count === 0) return;
    let i = 0;
    while (i < this.count) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this._swapRemove(i);
        continue;
      }
      const o = i * 3;
      const drag = Math.exp(-this.drag[i] * dt);
      this.vel[o + 1] -= GRAVITY * this.grav[i] * dt;
      this.vel[o] *= drag;
      this.vel[o + 1] *= drag;
      this.vel[o + 2] *= drag;
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] += this.vel[o + 1] * dt;
      this.pos[o + 2] += this.vel[o + 2] * dt;
      if (this.pos[o + 1] < FLOOR_Y) {
        this.pos[o + 1] = FLOOR_Y;
        if (this.vel[o + 1] < 0) this.vel[o + 1] *= -0.32;
        this.vel[o] *= 0.55;
        this.vel[o + 2] *= 0.55;
      }
      i++;
    }
    this._writeAttributes();
  }

  _swapRemove(i) {
    const last = --this.count;
    if (i === last) return;
    for (let k = 0; k < 3; k++) {
      this.pos[i * 3 + k] = this.pos[last * 3 + k];
      this.vel[i * 3 + k] = this.vel[last * 3 + k];
    }
    this.life[i] = this.life[last];
    this.maxLife[i] = this.maxLife[last];
    this.width[i] = this.width[last];
    this.grav[i] = this.grav[last];
    this.drag[i] = this.drag[last];
    this.palette[i] = this.palette[last];
  }

  _writeAttributes() {
    const head = this.aHead.array;
    const tail = this.aTail.array;
    const col = this.aColor.array;
    const wid = this.aWidth.array;
    for (let i = 0; i < this.count; i++) {
      const o = i * 3;
      const heat = clamp01(this.life[i] / this.maxLife[i]);
      // Blackbody-ish cooling: white-yellow core -> orange -> dull red, HDR so bloom catches it
      const pal = this.palette[i];
      if (pal === 2) {
        // Holy motes: a gentle cold glow that breathes out rather than cooling
        const intensity = 0.6 + 2.4 * heat;
        col[i * 4] = intensity * 0.72;
        col[i * 4 + 1] = intensity * 0.86;
        col[i * 4 + 2] = intensity;
        col[i * 4 + 3] = clamp01(heat * 1.4) * clamp01((1 - heat) * 6 + 0.2);
      } else if (pal === 1) {
        const intensity = 0.9 + 6.0 * heat * heat;
        col[i * 4] = intensity;
        col[i * 4 + 1] = intensity * (0.5 + 0.42 * heat);
        col[i * 4 + 2] = intensity * (0.1 + 0.3 * heat * heat);
        col[i * 4 + 3] = clamp01(heat * 1.8);
      } else {
        const intensity = 0.8 + 7.0 * heat * heat;
        col[i * 4] = intensity;
        col[i * 4 + 1] = intensity * (0.22 + 0.68 * heat);
        col[i * 4 + 2] = intensity * (0.03 + 0.42 * heat * heat);
        col[i * 4 + 3] = clamp01(heat * 1.8);
      }
      const vx = this.vel[o];
      const vy = this.vel[o + 1];
      const vz = this.vel[o + 2];
      const speed = Math.hypot(vx, vy, vz);
      const streak = Math.min(0.32, speed * 0.028) / Math.max(speed, 1e-4);
      head[o] = this.pos[o];
      head[o + 1] = this.pos[o + 1];
      head[o + 2] = this.pos[o + 2];
      tail[o] = this.pos[o] - vx * streak;
      tail[o + 1] = this.pos[o + 1] - vy * streak;
      tail[o + 2] = this.pos[o + 2] - vz * streak;
      wid[i] = this.width[i] * (0.55 + 0.45 * heat);
    }
    this.geometry.instanceCount = this.count;
    this.aHead.needsUpdate = true;
    this.aTail.needsUpdate = true;
    this.aColor.needsUpdate = true;
    this.aWidth.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------------------------------------
 * Dust: soft, irregular sprite puffs that billow, drag to a stop and thin out (replaces spheres).
 * --------------------------------------------------------------------------------------------- */
export class DustSystem {
  constructor(scene, max = 140) {
    this.group = new THREE.Group();
    this.group.renderOrder = 15;
    scene.add(this.group);
    this.texture = createDustTexture();
    this.pool = [];
    this.active = [];
    for (let i = 0; i < max; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false, opacity: 0 });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);
      this.pool.push(sprite);
    }
  }

  emit(x, y, z, count, { spread = 0.3, speed = 0.7, size = 0.32, life = 0.75, rise = 0.35, color = 0xb7aa94, opacity = 0.55, dir = null } = {}) {
    for (let n = 0; n < count; n++) {
      const sprite = this.pool.pop();
      if (!sprite) return;
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.8);
      const p = {
        sprite,
        vx: Math.cos(a) * sp + (dir ? dir.x * speed * 0.9 : 0),
        vy: rise * (0.4 + Math.random() * 0.9),
        vz: Math.sin(a) * sp + (dir ? dir.z * speed * 0.9 : 0),
        age: 0,
        life: life * (0.7 + Math.random() * 0.6),
        size: size * (0.7 + Math.random() * 0.6),
        opacity: opacity * (0.7 + Math.random() * 0.3),
        spin: (Math.random() - 0.5) * 1.6,
      };
      sprite.position.set(x + (Math.random() - 0.5) * spread, y + Math.random() * 0.06, z + (Math.random() - 0.5) * spread);
      sprite.material.color.setHex(color);
      sprite.material.rotation = Math.random() * Math.PI * 2;
      sprite.material.opacity = 0;
      sprite.scale.setScalar(p.size * 0.5);
      sprite.visible = true;
      this.active.push(p);
    }
  }

  clear() {
    for (const p of this.active) {
      p.sprite.visible = false;
      this.pool.push(p.sprite);
    }
    this.active = [];
  }

  update(dt) {
    const drag = Math.exp(-3.2 * dt);
    this.active = this.active.filter((p) => {
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) {
        p.sprite.visible = false;
        this.pool.push(p.sprite);
        return false;
      }
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * drag + 0.05 * dt;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      p.sprite.scale.setScalar(p.size * (0.5 + 1.6 * Math.sqrt(k)));
      p.sprite.material.rotation += p.spin * dt;
      const fadeIn = clamp01(p.age / 0.06);
      p.sprite.material.opacity = p.opacity * fadeIn * Math.pow(1 - k, 1.6);
      return true;
    });
  }
}

/* ------------------------------------------------------------------------------------------------
 * Short-lived effects: blade-swipe arcs, contact flashes, and physical debris (weapons, crown).
 * --------------------------------------------------------------------------------------------- */
const SLASH_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SLASH_FRAGMENT = /* glsl */ `
  uniform float uHead;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float behind = uHead - vUv.x;
    float trail = behind < 0.0 ? 0.0 : exp(-behind * 11.0);
    float edge = smoothstep(0.55, 1.0, vUv.y) * (1.0 - smoothstep(0.96, 1.0, vUv.y) * 0.6);
    float a = clamp(trail * edge * edge * uOpacity * 0.55, 0.0, 1.0);
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
  }
`;

function buildArcGeometry(startAngle, endAngle, innerR, outerR, segments = 28) {
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const a = startAngle + (endAngle - startAngle) * u;
    const c = Math.cos(a);
    const s = Math.sin(a);
    positions.push(c * innerR, s * innerR, 0, c * outerR, s * outerR, 0);
    uvs.push(u, 0, u, 1);
    if (i < segments) {
      const k = i * 2;
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export class FxLayer {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.glowTexture = createGlowTexture();
    this.slashes = [];
    this.flashes = [];
    this.debris = [];
    this.decals = [];
    this.rings = [];
    this.ghosts = [];
  }

  // A scar left on the floor; it lingers past the fight and fades out
  spawnDecal(x, z, kind, { size = 1, rotation = Math.random() * Math.PI * 2, life = 3.2, opacity = 0.9 } = {}) {
    const mat = new THREE.MeshBasicMaterial({
      map: decalTexture(kind),
      transparent: true,
      depthWrite: false,
      opacity: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, kind === 'skid' ? size * 0.5 : size), mat);
    mesh.rotation.set(-Math.PI / 2, 0, rotation);
    mesh.position.set(x, FLOOR_Y + 0.004 + this.decals.length * 0.0005, z);
    mesh.renderOrder = 2;
    this.group.add(mesh);
    this.decals.push({ mesh, age: 0, life, opacity });
  }

  // Expanding ring of light on the floor (consecrated ground under the bishop's staff)
  spawnLightRing(x, z, { color = [1.4, 1.7, 2.4], from = 0.15, to = 1.6, life = 0.5, width = 0.06 } = {}) {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color[0], color[1], color[2]),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(1 - width, 1, 64), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, FLOOR_Y + 0.01, z);
    this.group.add(mesh);
    this.rings.push({ mesh, age: 0, life, from, to });
  }

  // Motion blur by persistence: a frozen, fading copy of the fighter's card where it just was
  // A small fixed pool is reused: allocating GPU buffers every few frames starves weaker GPUs.
  spawnGhost(card, { opacity = 0.26, life = 0.09 } = {}) {
    if (!this.ghostPool) this.ghostPool = [];
    let slot = this.ghostPool.find((g) => !g.busy);
    if (!slot) {
      if (this.ghostPool.length >= 6) return;
      const mat = card.material.clone();
      mat.transparent = true;
      mat.depthWrite = false;
      mat.alphaTest = 0.05;
      const mesh = new THREE.Mesh(card.geometry.clone(), mat);
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = 5;
      mesh.visible = false;
      this.group.add(mesh);
      slot = { mesh, busy: false };
      this.ghostPool.push(slot);
    }
    const { mesh } = slot;
    const src = card.geometry.attributes.position;
    const dst = mesh.geometry.attributes.position;
    if (src.count !== dst.count) return;
    dst.array.set(src.array);
    dst.needsUpdate = true;
    mesh.material.map = card.material.map;
    mesh.material.emissiveMap = card.material.emissiveMap;
    mesh.material.color.copy(card.material.color);
    mesh.material.emissive.copy(card.material.emissive);
    mesh.material.opacity = opacity;
    card.updateWorldMatrix(true, false);
    mesh.matrix.copy(card.matrixWorld);
    mesh.visible = true;
    slot.busy = true;
    this.ghosts.push({ slot, age: 0, life, opacity });
  }

  // Physical fragments: lance splinters ('wood') or chipped flagstone ('stone')
  spawnShards(pos, axis, kind, count, { speed = 1.6, up = 2.0 } = {}) {
    const geos = getShardGeometries()[kind];
    const base = kind === 'wood'
      ? { color: 0x8a5d33, roughness: 0.85, metalness: 0 }
      : { color: 0x8d8880, roughness: 0.95, metalness: 0 };
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({ ...base, transparent: true });
      if (kind === 'wood') mat.color.offsetHSL(0, 0, (Math.random() - 0.5) * 0.12);
      const shard = new THREE.Mesh(geos[i % geos.length], mat);
      shard.userData.sharedGeometry = true;
      shard.castShadow = true;
      shard.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      const vel = new THREE.Vector3(
        axis.x * speed * (0.4 + Math.random()) + (Math.random() - 0.5) * speed,
        up * (0.5 + Math.random() * 0.7),
        axis.z * speed * (0.4 + Math.random()) + (Math.random() - 0.5) * speed
      );
      const spin = new THREE.Vector3((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30);
      const p = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.1, (Math.random() - 0.5) * 0.1, (Math.random() - 0.5) * 0.1));
      this.spawnDebris(shard, p, vel, spin, { restitution: kind === 'wood' ? 0.3 : 0.18, settleFade: 0.25 + Math.random() * 0.3 });
    }
  }

  // Blade swipe in the plane spanned by the attack axis and a tilted "up": a bright leading edge with
  // a quickly decaying smear behind it, like a sword caught by a fast shutter.
  spawnSlash(origin, axis, { tilt = 0.4, from = 1.9, to = -0.7, inner = 0.5, outer = 0.78, sweep = 0.075, hold = 0.08, color = [1.7, 1.65, 1.55] } = {}) {
    const fwd = new THREE.Vector3(axis.x, 0, axis.z).normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(fwd, up).normalize();
    const yAxis = up.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(side, Math.sin(tilt)).normalize();
    const zAxis = new THREE.Vector3().crossVectors(fwd, yAxis).normalize();
    const mat = new THREE.ShaderMaterial({
      vertexShader: SLASH_VERTEX,
      fragmentShader: SLASH_FRAGMENT,
      uniforms: {
        uHead: { value: 0 },
        uOpacity: { value: 1 },
        uColor: { value: new THREE.Color(color[0], color[1], color[2]) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(buildArcGeometry(from, to, inner, outer), mat);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.makeBasis(fwd, yAxis, zAxis).setPosition(origin);
    mesh.renderOrder = 19;
    this.group.add(mesh);
    this.slashes.push({ mesh, age: 0, sweep, hold });
  }

  spawnFlash(pos, { size = 0.5, life = 0.07, color = [2.6, 2.3, 1.9] } = {}) {
    const mat = new THREE.SpriteMaterial({
      map: this.glowTexture,
      color: new THREE.Color(color[0], color[1], color[2]),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(pos);
    sprite.scale.setScalar(size * 0.4);
    sprite.renderOrder = 21;
    this.group.add(sprite);
    this.flashes.push({ sprite, age: 0, life, size });
  }

  // Rigid debris with gravity, spin, floor bounces and friction; fades once it has come to rest.
  spawnDebris(object, pos, vel, spin, { restitution = 0.34, onBounce = null, settleFade = 0.35 } = {}) {
    object.position.copy(pos);
    this.group.add(object);
    this.debris.push({ object, vel: vel.clone(), spin: spin.clone(), restitution, onBounce, bounces: 0, rest: 0, settleFade });
  }

  clear() {
    for (const s of this.slashes) this.group.remove(s.mesh);
    for (const f of this.flashes) this.group.remove(f.sprite);
    for (const d of this.debris) this._dropObject(d.object);
    for (const d of this.decals) this._drop(d.mesh);
    for (const r of this.rings) this._drop(r.mesh);
    for (const g of this.ghosts) {
      g.slot.busy = false;
      g.slot.mesh.visible = false;
    }
    this.slashes = [];
    this.flashes = [];
    this.debris = [];
    this.decals = [];
    this.rings = [];
    this.ghosts = [];
  }

  _drop(mesh) {
    this.group.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.dispose();
  }

  // Debris may be a group (sword, crown) or share cached geometry (shards): free only what it owns
  _dropObject(object) {
    this.group.remove(object);
    object.traverse((o) => {
      if (o.material) o.material.dispose();
      if (o.geometry && !o.userData.sharedGeometry) o.geometry.dispose();
    });
  }

  update(dt) {
    this.decals = this.decals.filter((d) => {
      d.age += dt;
      const fadeIn = clamp01(d.age / 0.06);
      const fadeOut = clamp01((d.life - d.age) / 0.8);
      d.mesh.material.opacity = d.opacity * fadeIn * fadeOut;
      if (d.age >= d.life) {
        this._drop(d.mesh);
        return false;
      }
      return true;
    });

    this.rings = this.rings.filter((r) => {
      r.age += dt;
      const k = clamp01(r.age / r.life);
      const s = r.from + (r.to - r.from) * easeOutCubic(k);
      r.mesh.scale.set(s, s, 1);
      r.mesh.material.opacity = Math.pow(1 - k, 1.5);
      if (k >= 1) {
        this._drop(r.mesh);
        return false;
      }
      return true;
    });

    this.ghosts = this.ghosts.filter((g) => {
      g.age += dt;
      const k = clamp01(g.age / g.life);
      g.slot.mesh.material.opacity = g.opacity * (1 - k);
      if (k >= 1) {
        g.slot.busy = false;
        g.slot.mesh.visible = false;
        return false;
      }
      return true;
    });

    this.slashes = this.slashes.filter((s) => {
      s.age += dt;
      const u = s.mesh.material.uniforms;
      u.uHead.value = Math.min(1.15, s.age / s.sweep);
      const fade = s.age > s.sweep ? 1 - (s.age - s.sweep) / s.hold : 1;
      u.uOpacity.value = Math.max(0, fade);
      if (fade <= 0) {
        this.group.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mesh.material.dispose();
        return false;
      }
      return true;
    });

    this.flashes = this.flashes.filter((f) => {
      f.age += dt;
      const k = f.age / f.life;
      if (k >= 1) {
        this.group.remove(f.sprite);
        f.sprite.material.dispose();
        return false;
      }
      f.sprite.scale.setScalar(f.size * (0.4 + 0.9 * easeOutQuad(k)));
      f.sprite.material.opacity = Math.pow(1 - k, 1.4);
      return true;
    });

    this.debris = this.debris.filter((d) => {
      const o = d.object;
      d.vel.y -= GRAVITY * dt;
      o.position.addScaledVector(d.vel, dt);
      o.rotation.x += d.spin.x * dt;
      o.rotation.y += d.spin.y * dt;
      o.rotation.z += d.spin.z * dt;
      if (o.position.y < 0.035) {
        o.position.y = 0.035;
        if (d.vel.y < -0.4) {
          d.bounces += 1;
          if (d.onBounce) d.onBounce(o.position, d.bounces, -d.vel.y);
          d.vel.y = -d.vel.y * d.restitution;
        } else {
          d.vel.y = 0;
        }
        d.vel.x *= 0.6;
        d.vel.z *= 0.6;
        d.spin.multiplyScalar(0.5);
        // Lay flat as it settles
        o.rotation.x += (Math.PI / 2 - (o.rotation.x % Math.PI)) * Math.min(1, dt * 10);
      }
      if (o.position.y <= 0.036 && Math.hypot(d.vel.x, d.vel.z) < 0.05) d.rest += dt;
      if (d.rest > d.settleFade) {
        const fade = 1 - (d.rest - d.settleFade) / 0.3;
        o.traverse((m) => {
          if (m.material) m.material.opacity = Math.max(0, fade);
        });
        if (fade <= 0) {
          this._dropObject(o);
          return false;
        }
      }
      return true;
    });
  }
}

/* ------------------------------------------------------------------------------------------------
 * Volumetric light: a soft cone of light from the duel spotlight with dust motes drifting in it.
 * Brightness follows how much air the eye looks through (thicker in the middle of the cone).
 * --------------------------------------------------------------------------------------------- */
const SHAFT_VERTEX = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  varying float vH;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    vH = uv.y;
    gl_Position = projectionMatrix * mv;
  }
`;
const SHAFT_FRAGMENT = /* glsl */ `
  uniform float uIntensity;
  uniform vec3 uColor;
  varying vec3 vN;
  varying vec3 vV;
  varying float vH;
  void main() {
    float thickness = pow(abs(dot(vN, vV)), 2.2);
    float fall = smoothstep(0.0, 0.35, vH) * (0.35 + 0.65 * (1.0 - vH));
    gl_FragColor = vec4(uColor, thickness * fall * uIntensity);
    #include <colorspace_fragment>
  }
`;

export class LightShaft {
  constructor(scene, moteCount = 220) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: SHAFT_VERTEX,
      fragmentShader: SHAFT_FRAGMENT,
      uniforms: { uIntensity: { value: 0 }, uColor: { value: new THREE.Color(1.0, 0.93, 0.8) } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    // Unit cone: narrow at the lamp (top, uv.y = 1), wide on the floor (uv.y = 0)
    const geo = new THREE.CylinderGeometry(0.08, 1, 1, 40, 1, true);
    geo.translate(0, -0.5, 0);
    this.cone = new THREE.Mesh(geo, this.material);
    this.cone.renderOrder = 18;
    this.cone.frustumCulled = false;
    this.cone.visible = false;
    scene.add(this.cone);

    this.moteCount = moteCount;
    this.motePos = new Float32Array(moteCount * 3);
    this.moteSeed = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      this.moteSeed[i * 3] = Math.random();
      this.moteSeed[i * 3 + 1] = Math.random();
      this.moteSeed[i * 3 + 2] = Math.random() * 100;
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.BufferAttribute(this.motePos, 3).setUsage(THREE.DynamicDrawUsage));
    this.moteMat = new THREE.PointsMaterial({
      size: 0.018,
      map: createGlowTexture(),
      color: new THREE.Color(1.6, 1.45, 1.2),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.motes = new THREE.Points(mGeo, this.moteMat);
    this.motes.frustumCulled = false;
    this.motes.visible = false;
    scene.add(this.motes);
    this.time = 0;
    this.up = new THREE.Vector3(0, 1, 0);
    this.dir = new THREE.Vector3();
  }

  update(dt, amount, lampPos, floorPos) {
    this.time += dt;
    const on = amount > 0.01 && lampPos && floorPos;
    this.cone.visible = Boolean(on);
    this.motes.visible = Boolean(on);
    if (!on) return;
    const radius = 1.05;
    this.dir.copy(lampPos).sub(floorPos);
    const len = this.dir.length();
    this.cone.position.copy(lampPos);
    this.cone.quaternion.setFromUnitVectors(this.up, this.dir.normalize());
    this.cone.scale.set(radius, len, radius);
    this.material.uniforms.uIntensity.value = 0.075 * amount;

    // Motes live in the lower half of the beam, drifting on slow air currents
    const arr = this.motePos;
    for (let i = 0; i < this.moteCount; i++) {
      const s0 = this.moteSeed[i * 3];
      const s1 = this.moteSeed[i * 3 + 1];
      const s2 = this.moteSeed[i * 3 + 2];
      const h = (s0 + this.time * (0.015 + 0.03 * s1)) % 1;
      const along = 0.35 + 0.62 * h;
      const r = radius * along * Math.sqrt(s1) * 0.9;
      const a = s2 + this.time * 0.08 + smoothNoise(this.time * 0.3, s2) * 0.6;
      const px = lampPos.x + (floorPos.x - lampPos.x) * along + Math.cos(a) * r;
      const py = lampPos.y + (floorPos.y - lampPos.y) * along + smoothNoise(this.time * 0.5, s2 + 3) * 0.03;
      const pz = lampPos.z + (floorPos.z - lampPos.z) * along + Math.sin(a) * r;
      arr[i * 3] = px;
      arr[i * 3 + 1] = Math.max(0.05, py);
      arr[i * 3 + 2] = pz;
    }
    this.motes.geometry.attributes.position.needsUpdate = true;
    this.moteMat.opacity = 0.75 * amount;
  }
}

/**
 * Final camera-look pass (runs after tone mapping, in display space): film grain, a subtle
 * filmic grade (warm highlights, cool lifted shadows, a touch of contrast), lens vignette, and
 * radial chromatic aberration that flares on hard impacts like a real lens taking a jolt.
 */
export const CinematicShader = {
  name: 'CinematicShader',
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uGrain: { value: 0 },
    uGrade: { value: 0 },
    uVignette: { value: 0 },
    uAberration: { value: 0 },
    // depth of field: the duel stays sharp, the hall behind (and anything close to the lens) goes soft
    tDepth: { value: null },
    uDof: { value: 0 },
    uFocus: { value: 4 },
    uNear: { value: 0.1 },
    uFar: { value: 90 },
    uTexel: { value: null },
    uMaxBlur: { value: 7 },
    // brief directional shutter blur during fast weapon swings
    uMotionBlur: { value: 0 },
    uBlurDir: { value: new THREE.Vector2(1, 0) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrain;
    uniform float uGrade;
    uniform float uVignette;
    uniform float uAberration;
    uniform sampler2D tDepth;
    uniform float uDof;
    uniform float uFocus;
    uniform float uNear;
    uniform float uFar;
    uniform vec2 uTexel;
    uniform float uMaxBlur;
    uniform float uMotionBlur;
    uniform vec2 uBlurDir;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    // circle of confusion (0 = in focus, 1 = maximum blur) from the scene depth
    float coc(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
      float z = (uNear * uFar) / (uFar - d * (uFar - uNear));
      return clamp(abs(z - uFocus) / max(z, 0.01) * 1.25 - 0.1, 0.0, 1.0) * uDof;
    }
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 off = c * uAberration * (0.4 + r2 * 3.0);
      vec3 col;
      float c0 = uDof > 0.001 ? coc(vUv) : 0.0;
      if (c0 > 0.03) {
        // gather blur on a golden-angle disc; in-focus taps are skipped so sharp fighters never
        // smear a halo into the soft background behind them
        vec3 acc = texture2D(tDiffuse, vUv).rgb;
        float wsum = 1.0;
        float radius = uMaxBlur * c0;
        for (int i = 0; i < 16; i++) {
          float fi = float(i);
          float tr = sqrt((fi + 0.5) / 16.0);
          float a = fi * 2.39996;
          vec2 uv = vUv + vec2(cos(a), sin(a)) * tr * radius * uTexel;
          float sc = coc(uv);
          float w = clamp((sc - tr * c0) * 5.0 + 1.0, 0.0, 1.0);
          acc += texture2D(tDiffuse, uv).rgb * w;
          wsum += w;
        }
        col = acc / wsum;
      } else {
        col = vec3(
          texture2D(tDiffuse, vUv + off).r,
          texture2D(tDiffuse, vUv).g,
          texture2D(tDiffuse, vUv - off).b
        );
      }
      if (uMotionBlur > 0.005) {
        vec2 mStep = uBlurDir * uMotionBlur * 0.008;
        vec3 mAcc = col * 0.28;
        mAcc += (texture2D(tDiffuse, clamp(vUv + mStep * 0.35, 0.0, 1.0)).rgb
               + texture2D(tDiffuse, clamp(vUv - mStep * 0.35, 0.0, 1.0)).rgb) * 0.18;
        mAcc += (texture2D(tDiffuse, clamp(vUv + mStep * 0.75, 0.0, 1.0)).rgb
               + texture2D(tDiffuse, clamp(vUv - mStep * 0.75, 0.0, 1.0)).rgb) * 0.12;
        mAcc += (texture2D(tDiffuse, clamp(vUv + mStep * 1.15, 0.0, 1.0)).rgb
               + texture2D(tDiffuse, clamp(vUv - mStep * 1.15, 0.0, 1.0)).rgb) * 0.06;
        col = mAcc;
      }
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 graded = col;
      graded = mix(graded, graded * vec3(1.05, 1.0, 0.9), smoothstep(0.4, 0.95, l));
      graded += vec3(-0.012, 0.004, 0.022) * (1.0 - smoothstep(0.0, 0.3, l));
      graded = (graded - 0.5) * 1.07 + 0.5;
      col = mix(col, graded, uGrade);
      col *= 1.0 - uVignette * smoothstep(0.08, 0.5, r2);
      float g = hash(vUv * vec2(1733.0, 977.0) + fract(uTime * 7.31) * 91.0) - 0.5;
      col += g * uGrain * (1.0 - 0.6 * l);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

/* ------------------------------------------------------------------------------------------------
 * Rigid-body topple of a defeated warrior: an inverted pendulum pivoting on the feet,
 * theta'' = (3g / 2L) * sin(theta), starting from the blow's angular kick, plus a friction slide.
 * --------------------------------------------------------------------------------------------- */
class ToppleBody {
  constructor(mesh, axis, screenSign, { omega0 = 2.6, slide = 1.3, theta0 = 0.12, onLand = null } = {}) {
    this.mesh = mesh;
    this.axis = axis.clone();
    this.screenSign = screenSign;
    this.theta = theta0;
    this.omega = omega0;
    this.slideSpeed = slide;
    this.landed = false;
    this.bounces = 0;
    this.onLand = onLand;
    this.restTime = 0;
    const height = mesh.userData.cardH || 1.1;
    this.k = (3 * GRAVITY) / (2 * height);
    this.thetaMax = Math.PI / 2 - 0.07;
  }

  update(dt) {
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      if (!this.landed) {
        this.omega += this.k * Math.sin(this.theta) * h;
        this.theta += this.omega * h;
        if (this.theta >= this.thetaMax) {
          this.theta = this.thetaMax;
          if (this.bounces === 0 && this.onLand) this.onLand(this.omega);
          this.bounces += 1;
          if (this.omega > 1.2 && this.bounces < 3) {
            this.omega = -this.omega * 0.2;
          } else {
            this.omega = 0;
            this.landed = true;
          }
        }
      }
      const friction = this.theta > 1.0 ? 5.5 : 1.4;
      this.slideSpeed = Math.max(0, this.slideSpeed - friction * h);
      this.mesh.position.x += this.axis.x * this.slideSpeed * h;
      this.mesh.position.z += this.axis.z * this.slideSpeed * h;
    }
    if (this.landed) this.restTime += dt;

    const bb = this.mesh.userData.billboardGroup;
    bb.rotation.z = -this.theta * this.screenSign;
    // Keep the lying body on top of the floor (the card is centred on its own spine)
    this.mesh.position.y = FLOOR_Y + Math.sin(this.theta) * 0.11;
    const disc = this.mesh.userData.shadowDisc;
    if (disc) disc.material.opacity = 0.45 * Math.max(0, 1 - this.theta / 0.9);
  }
}

/* ------------------------------------------------------------------------------------------------
 * Fight choreography per attacker. Times are local to the exchange, in seconds.
 * offset: distance along the attack axis from the ready position; lean: radians toward opponent.
 * --------------------------------------------------------------------------------------------- */
const STYLES = {
  // Foot soldier: quick step-in thrust, no wasted motion
  thrust: {
    readyDist: 0.64,
    duration: 0.3,
    hit: 0.115,
    slashes: [{ at: 0.07, tilt: 0.15, from: 0.55, to: -0.2, inner: 0.56, outer: 0.82, sweep: 0.05 }],
    pose(tt) {
      if (tt < 0.07) return { offset: -0.07 * easeOutQuad(tt / 0.07), lean: -0.1, mode: 'guard', strength: 0.9, phase: tt * 20 };
      if (tt < 0.13) {
        const k = (tt - 0.07) / 0.06;
        return { offset: -0.07 + 0.31 * easeOutCubic(k), lean: 0.3, mode: 'swing', strength: 1.3 * k, phase: k * Math.PI };
      }
      const k = clamp01((tt - 0.13) / 0.17);
      return { offset: 0.24 - 0.07 * easeOutQuad(k), lean: 0.12, mode: 'swing', strength: 1.3 * (1 - k), phase: Math.PI };
    },
  },
  // Swordmaster: cut, the defender parries (blade bind), reset, then the decisive reverse cut
  combo: {
    readyDist: 0.64,
    duration: 0.46,
    parry: 0.125,
    hit: 0.285,
    slashes: [
      { at: 0.08, tilt: 0.55, from: 1.95, to: -0.35, sweep: 0.06 },
      { at: 0.23, tilt: -0.6, from: -0.75, to: 1.35, sweep: 0.06 },
    ],
    pose(tt) {
      if (tt < 0.08) return { offset: -0.05 * easeOutQuad(tt / 0.08), lean: -0.12, mode: 'guard', strength: 0.9, phase: tt * 18 };
      if (tt < 0.15) {
        const k = (tt - 0.08) / 0.07;
        return { offset: -0.05 + 0.18 * easeOutCubic(k), lean: 0.26, mode: 'swing', strength: 1.25 * k, phase: k * Math.PI };
      }
      if (tt < 0.23) {
        const k = (tt - 0.15) / 0.08;
        return { offset: 0.13 - 0.1 * easeOutQuad(k), lean: -0.06, mode: 'guard', strength: 0.85, phase: 2 + k };
      }
      if (tt < 0.31) {
        const k = (tt - 0.23) / 0.08;
        return { offset: 0.03 + 0.33 * easeOutCubic(k), lean: 0.36, mode: 'swing', strength: -1.5 * k, phase: k * Math.PI };
      }
      const k = clamp01((tt - 0.31) / 0.15);
      return { offset: 0.36 - 0.1 * easeOutQuad(k), lean: 0.1, mode: 'swing', strength: -1.5 * (1 - k), phase: Math.PI };
    },
  },
  // Heavy weapon (halberd / staff): big wind-up, overhead chop that breaks the guard
  heavy: {
    readyDist: 0.7,
    duration: 0.4,
    hit: 0.19,
    heavy: true,
    slashes: [{ at: 0.14, tilt: 0.0, from: 2.2, to: -0.55, inner: 0.6, outer: 0.92, sweep: 0.055 }],
    pose(tt) {
      if (tt < 0.14) {
        const k = tt / 0.14;
        return { offset: -0.1 * easeOutQuad(k), lift: 0.05 * Math.sin(k * Math.PI * 0.5), lean: -0.27, mode: 'guard', strength: 1.2, phase: k * 2 };
      }
      if (tt < 0.21) {
        const k = (tt - 0.14) / 0.07;
        return { offset: -0.1 + 0.37 * easeOutCubic(k), lift: 0.05 * (1 - k), lean: 0.42, mode: 'swing', strength: 1.6 * k, phase: k * Math.PI };
      }
      const k = clamp01((tt - 0.21) / 0.19);
      return { offset: 0.27, lift: 0, lean: 0.2 - 0.12 * k, mode: 'guard', strength: 1.1 * (1 - k), phase: 3 };
    },
  },
  // Footman: shield bash knocks the guard aside, then a short stabbing thrust through the gap
  bash: {
    readyDist: 0.7,
    duration: 0.4,
    bash: 0.075,
    hit: 0.215,
    slashes: [{ at: 0.165, tilt: 0.15, from: 0.55, to: -0.2, inner: 0.56, outer: 0.82, sweep: 0.045 }],
    pose(tt) {
      if (tt < 0.075) {
        const k = tt / 0.075;
        return { offset: 0.16 * easeOutCubic(k), lean: 0.24, mode: 'guard', strength: 1.25, phase: k * 2 };
      }
      if (tt < 0.15) {
        const k = (tt - 0.075) / 0.075;
        return { offset: 0.16 - 0.08 * easeOutQuad(k), lean: -0.04, mode: 'guard', strength: 0.9, phase: 2 + k };
      }
      if (tt < 0.22) {
        const k = (tt - 0.15) / 0.07;
        return { offset: 0.08 + 0.3 * easeOutCubic(k), lean: 0.34, mode: 'swing', strength: 1.3 * k, phase: k * Math.PI };
      }
      const k = clamp01((tt - 0.22) / 0.18);
      return { offset: 0.38 - 0.08 * easeOutQuad(k), lean: 0.12, mode: 'swing', strength: 1.3 * (1 - k), phase: Math.PI };
    },
  },
  // Queen: a three-cut flurry; the first two are blocked, the third gets through
  flurry: {
    readyDist: 0.66,
    duration: 0.5,
    parries: [0.085, 0.165],
    hit: 0.25,
    slashes: [
      { at: 0.04, tilt: 0.55, from: 1.95, to: -0.35, sweep: 0.045 },
      { at: 0.12, tilt: -0.6, from: -0.75, to: 1.35, sweep: 0.045 },
      { at: 0.205, tilt: 0.05, from: 2.3, to: -0.6, sweep: 0.045 },
    ],
    pose(tt) {
      if (tt < 0.04) return { offset: -0.04 * easeOutQuad(tt / 0.04), lean: -0.1, mode: 'guard', strength: 0.9, phase: tt * 20 };
      const cuts = [[0.04, -0.04, 0.06, 1], [0.12, 0.06, 0.14, -1], [0.205, 0.14, 0.38, 1]];
      for (const [at, from, to, sign] of cuts) {
        if (tt < at + 0.08) {
          const k = clamp01((tt - at) / 0.08);
          return { offset: from + (to - from) * easeOutCubic(k), lean: 0.3, mode: 'swing', strength: sign * 1.35 * Math.min(1, k * 2), phase: k * Math.PI };
        }
      }
      const k = clamp01((tt - 0.285) / 0.215);
      return { offset: 0.38 - 0.08 * easeOutQuad(k), lean: 0.1, mode: 'swing', strength: 1.35 * (1 - k), phase: Math.PI };
    },
  },
  // King: the executioner's blow. A long, visible wind-up, then one crushing two-handed chop
  execute: {
    readyDist: 0.72,
    duration: 0.5,
    hit: 0.27,
    heavy: true,
    slashes: [{ at: 0.2, tilt: 0.0, from: 2.45, to: -0.65, inner: 0.6, outer: 0.98, sweep: 0.06 }],
    pose(tt) {
      if (tt < 0.2) {
        const k = tt / 0.2;
        return { offset: -0.12 * easeOutQuad(k), lift: 0.06 * Math.sin(k * Math.PI * 0.5), lean: -0.34, mode: 'guard', strength: 1.25, phase: k * 2 };
      }
      if (tt < 0.28) {
        const k = (tt - 0.2) / 0.08;
        return { offset: -0.12 + 0.48 * easeOutCubic(k), lift: 0.06 * (1 - k), lean: 0.52, mode: 'swing', strength: 1.7 * k, phase: k * Math.PI };
      }
      const k = clamp01((tt - 0.28) / 0.22);
      return { offset: 0.36, lean: 0.26 - 0.16 * k, mode: 'guard', strength: 1.2 * (1 - k), phase: 3 };
    },
  },
  // Bishop: the staff is raised high and brought down; the blow lands with a burst of light
  smite: {
    readyDist: 0.72,
    duration: 0.44,
    hit: 0.21,
    heavy: true,
    slashes: [{ at: 0.15, tilt: -0.25, from: 2.1, to: -0.5, inner: 0.62, outer: 0.95, sweep: 0.06 }],
    pose(tt) {
      if (tt < 0.15) {
        const k = tt / 0.15;
        return { offset: -0.06 * k, lift: 0.09 * Math.sin(k * Math.PI * 0.5), lean: -0.2, mode: 'guard', strength: 1.1, phase: k * 2 };
      }
      if (tt < 0.23) {
        const k = (tt - 0.15) / 0.08;
        return { offset: -0.06 + 0.38 * easeOutCubic(k), lift: 0.09 * (1 - k), lean: 0.46, mode: 'swing', strength: 1.5 * k, phase: k * Math.PI };
      }
      const k = clamp01((tt - 0.23) / 0.21);
      return { offset: 0.32, lean: 0.18 - 0.1 * k, mode: 'guard', strength: 1.0 * (1 - k), phase: 3 };
    },
  },
  // Cavalry: the approach does not stop; the lance hits at full gallop and the horse skids through
  charge: {
    readyDist: 0.42,
    duration: 0.26,
    hit: 0.004,
    charge: true,
    slashes: [],
    pose(tt) {
      const k = clamp01(tt / 0.26);
      return { offset: 0.3 * easeOutCubic(k), lean: 0.3 - 0.25 * k, mode: 'gallop', strength: 1.2 * (1 - k), phase: 9 + k * 3 };
    },
  },
};

const ATTACK_STYLE = { pawn: 'bash', knight: 'charge', bishop: 'smite', rook: 'heavy', queen: 'flurry', king: 'execute' };

// The Hidden Queen's ambush is a feint-and-riposte: she baits a block, then cuts through
export function styleForAttacker(pieceType, { reveal = false } = {}) {
  if (reveal) return 'combo';
  return ATTACK_STYLE[pieceType] || 'combo';
}

/* ------------------------------------------------------------------------------------------------
 * Signatures: what each piece's blow does to the world, so every capture looks and sounds unique.
 * --------------------------------------------------------------------------------------------- */
const UP = new THREE.Vector3(0, 1, 0);
const SIGNATURES = {
  pawn: {
    sparks: { palette: 'fire' },
  },
  knight: {
    sparks: { palette: 'fire', scale: 0.55 },
    ghost: 'approach',
    hooves: true,
    onHit(d, eng, p) {
      const m = eng.mesh.position;
      d.arena.fx.spawnShards(p, eng.axis, 'wood', 18, { speed: 2.4, up: 1.7 });
      d.arena.fx.spawnDecal(m.x + eng.axis.x * 0.5, m.z + eng.axis.z * 0.5, 'skid', {
        size: 1.2, rotation: Math.atan2(-eng.axis.z, eng.axis.x), opacity: 0.75,
      });
      d.arena.dust.emit(m.x, 0.03, m.z, 12, { spread: 0.3, speed: 1.8, size: 0.42, life: 1.0, dir: eng.axis });
      d.trauma = Math.min(1, d.trauma + 0.15);
      d._emit('splinter');
    },
  },
  bishop: {
    sparks: { palette: 'holy', scale: 0.5, speed: 0.7, life: 1.4, gravity: -0.05, drag: 2.6 },
    slashColor: [1.0, 1.25, 1.8],
    flash: [1.6, 2.0, 2.8],
    light: 0xbcd4ff,
    onHit(d, eng, p) {
      const m = eng.mesh.position;
      d.arena.fx.spawnLightRing(m.x, m.z, { to: 1.8, life: 0.6 });
      d.arena.fx.spawnLightRing(m.x, m.z, { to: 0.9, life: 0.35, width: 0.14, color: [2.2, 2.4, 2.8] });
      d.arena.fx.spawnDecal(m.x, m.z, 'scorch', { size: 1.1, opacity: 0.8 });
      d.arena.sparks.emit(new THREE.Vector3(m.x, 0.12, m.z), UP, 46, {
        speed: 0.8, spread: 1.4, up: 1.0, life: 1.5, palette: 'holy', gravity: -0.06, drag: 2.2, width: 0.006,
      });
      d.bloom = Math.min(1.4, d.bloom + 0.5);
      d._emit('smite');
    },
  },
  rook: {
    sparks: { palette: 'fire' },
    onHit(d, eng) {
      const m = eng.mesh.position;
      const at = new THREE.Vector3(m.x - eng.axis.x * 0.08, 0.06, m.z - eng.axis.z * 0.08);
      d.arena.fx.spawnDecal(at.x, at.z, 'crack', { size: 1.35 });
      d.arena.fx.spawnShards(at, eng.axis, 'stone', 14, { speed: 1.1, up: 2.6 });
      d.arena.dust.emit(at.x, 0.03, at.z, 18, { spread: 0.45, speed: 1.7, size: 0.5, life: 1.2, rise: 0.3 });
      d.trauma = Math.min(1, d.trauma + 0.25);
      d.fovPunch.velocity -= 20;
      d._emit('quake');
    },
  },
  queen: {
    sparks: { palette: 'gold', scale: 1.15 },
    slashColor: [1.9, 1.6, 1.05],
    ghost: 'swing',
  },
  king: {
    sparks: { palette: 'gold', scale: 1.2 },
    slashColor: [1.8, 1.4, 0.95],
    onHit(d, eng) {
      const m = eng.mesh.position;
      d.arena.fx.spawnDecal(m.x, m.z, 'crack', { size: 0.85, opacity: 0.7 });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        d.arena.dust.emit(m.x + Math.cos(a) * 0.15, 0.03, m.z + Math.sin(a) * 0.15, 1, {
          spread: 0.05, speed: 1.6, size: 0.36, life: 0.9, dir: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)),
        });
      }
      d._emit('execute');
    },
  },
  reveal: {
    sparks: { palette: 'gold', scale: 1.15 },
    slashColor: [1.9, 1.6, 1.05],
    ghost: 'swing',
  },
};

/* ------------------------------------------------------------------------------------------------
 * DuelDirector: runs one capture (or a capture chain ending in the King for checkmate),
 * driving both fighters, the physics, the effects and the camera. update() returns done=true
 * when the attacker stands on its final square and the fallen have faded.
 * --------------------------------------------------------------------------------------------- */
export class DuelDirector {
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
    this.lean = new Spring(170, 0.55);
    this.defLean = new Spring(150, 0.6);
    this.defPush = new Spring(240, 0.5);
    this.stride = 0;
    this.attacker = cfg.attackerMesh;
    this.arena.prepareFighter(this.attacker);
    this.attackerType = cfg.attackerType;
    this.sig = SIGNATURES[cfg.signature] || SIGNATURES[cfg.attackerType] || SIGNATURES.pawn;
    this.ghostTimer = 0;
    this.moveMode = arena.getMoveAnimMode(cfg.attackerType);
    this.bodies = [];
    this.tmpV = new THREE.Vector3();
    this.camShot = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
    this.camFrom = { pos: cfg.savedCamPos.clone(), target: cfg.savedTarget.clone(), fov: arena.baseFov };
    this.segmentKey = null;
    this._buildTimeline();
  }

  _duelFov() {
    const aspect = this.arena.camera.aspect;
    return aspect < 0.95 ? this.arena.baseFov + 6 : this.arena.baseFov - 6;
  }

  _profileShot(eng, out) {
    const aspect = Math.max(0.3, this.arena.camera.aspect);
    const fov = THREE.MathUtils.degToRad(this._duelFov());
    // Wide enough to keep both full bodies and the fall in frame; heavier fighters slide further
    const halfSpan = eng.style.heavy || eng.style.charge ? 1.3 : eng.royal ? 1.22 : 1.15;
    const dist = clamp(halfSpan / (Math.tan(fov / 2) * aspect), 2.0, 5.2);
    const midX = (eng.readyPos.x + eng.center.x) / 2;
    const midZ = (eng.readyPos.z + eng.center.z) / 2;
    const height = eng.royal ? 0.72 : 0.86;
    out.pos.set(midX + eng.side.x * dist - eng.axis.x * 0.1, height, midZ + eng.side.z * dist - eng.axis.z * 0.1);
    out.target.set(midX + eng.axis.x * 0.05, 0.6, midZ + eng.axis.z * 0.05);
    return out;
  }

  _buildTimeline() {
    const cfg = this.cfg;
    const camPos = cfg.savedCamPos;
    let cursor = new THREE.Vector3(cfg.startW.x, 0, cfg.startW.z);
    let t = 0;
    this.engs = cfg.engagements.map((e, idx) => {
      const style = STYLES[e.style] || STYLES.combo;
      const center = new THREE.Vector3(e.center.x, 0, e.center.z);
      const axis = center.clone().sub(cursor);
      axis.y = 0;
      if (axis.lengthSq() < 1e-6) axis.set(0, 0, -1);
      axis.normalize();
      // Camera sits on whichever side of the fight line it already looks from
      const toCam = new THREE.Vector3(camPos.x - center.x, 0, camPos.z - center.z);
      const perp = new THREE.Vector3(-axis.z, 0, axis.x);
      const side = perp.dot(toCam) >= 0 ? perp : perp.negate();
      // Screen-right for a camera looking along -side
      const right = new THREE.Vector3(side.z, 0, -side.x);
      const screenSign = axis.dot(right) >= 0 ? 1 : -1;
      const readyPos = center.clone().addScaledVector(axis, -style.readyDist);
      const dist = cursor.distanceTo(readyPos);
      const approachT = style.charge ? clamp(0.18 + 0.05 * dist, 0.22, 0.5) : clamp(0.2 + 0.055 * dist, 0.24, 0.55);
      const eng = {
        ...e,
        idx,
        style,
        center,
        axis,
        side,
        screenSign,
        readyPos,
        from: cursor.clone(),
        approach: { start: t, end: t + approachT },
        exchange: { start: t + approachT, end: t + approachT + style.duration },
        hitTime: t + approachT + style.hit,
        hit: false,
        body: null,
        defBase: center.clone(),
      };
      eng.mesh.position.set(center.x, FLOOR_Y, center.z);
      t = eng.exchange.end;
      cursor = readyPos.clone().addScaledVector(axis, style.pose(style.duration).offset);
      // Chained fights (checkmate through a blocker) keep momentum: little pause between them
      if (idx < cfg.engagements.length - 1) t += 0.02;
      return eng;
    });

    for (const eng of this.engs) {
      const st = eng.style;
      // Defender steps down off the pedestal once the camera is already moving in
      const stepDown = eng.approach.start + 0.4 * (eng.approach.end - eng.approach.start);
      eng.ready = false;
      this.events.push({ time: stepDown, fn: () => { this.arena.prepareFighter(eng.mesh); eng.ready = true; } });
      for (const s of st.slashes) this.events.push({ time: eng.exchange.start + s.at, fn: () => this._slash(eng, s) });
      const parries = st.parries || (st.parry !== undefined ? [st.parry] : []);
      for (const pt of parries) this.events.push({ time: eng.exchange.start + pt, fn: () => this._parry(eng) });
      if (st.bash !== undefined) this.events.push({ time: eng.exchange.start + st.bash, fn: () => this._bash(eng) });
      this.events.push({ time: eng.hitTime, fn: () => this._hit(eng) });
    }
    const first = this.engs[0];
    if (this.cfg.morphTo) {
      this.events.push({ time: first.exchange.start - 0.02, fn: () => this._morph() });
    }

    const last = this.engs[this.engs.length - 1];
    const linger = last.royal ? 0.55 : 0.3;
    this.walkFrom = cursor.clone();
    const finalW = new THREE.Vector3(this.cfg.finalW.x, 0, this.cfg.finalW.z);
    this.finalW = finalW;
    const walkDist = cursor.distanceTo(finalW);
    this.walk = { start: last.hitTime + linger, end: last.hitTime + linger + clamp(0.14 + 0.16 * walkDist, 0.18, 0.45) };
    this.walk.start = Math.max(this.walk.start, last.exchange.end);
    this.walk.end = Math.max(this.walk.end, this.walk.start + 0.18);
    this.settle = { start: this.walk.end, end: this.walk.end + 0.12 };
    this.cameraReturn = { start: this.walk.start, end: Math.max(this.settle.end, this.walk.start + 0.36) };
    this.endTime = this.cameraReturn.end;
    this.remounted = false;

    for (const eng of this.engs) {
      this.ramps.push(eng.royal
        ? { start: eng.hitTime + 0.002, end: eng.hitTime + 0.11, scale: 0.3 }
        : { start: eng.hitTime + 0.002, end: eng.hitTime + 0.065, scale: 0.42 });
    }
    this.events.sort((a, b) => a.time - b.time);
  }

  _emit(stage) {
    if (this.cfg.onImpact) this.cfg.onImpact(stage);
  }

  _slash(eng, s) {
    const origin = this.attacker.position.clone();
    origin.y = 0.7;
    origin.addScaledVector(eng.axis, 0.06);
    this.arena.fx.spawnSlash(origin, eng.axis, this.sig.slashColor ? { ...s, color: this.sig.slashColor } : s);
    this._emit('whoosh');
  }

  _contactPoint(eng, height) {
    return this.attacker.position.clone().lerp(eng.mesh.position, 0.55).setY(height);
  }

  _parry(eng) {
    const p = this._contactPoint(eng, 0.82);
    const up = this.tmpV.set(0, 0.6, 0).addScaledVector(eng.side, 0.6);
    const palette = this.sig.sparks.palette;
    this.arena.sparks.emit(p, up, 26, { speed: 3.0, spread: 0.9, up: 0.9, life: palette === 'holy' ? 0.6 : 0.32, palette });
    this.arena.fx.spawnFlash(p, { size: 0.3, life: 0.05 });
    this.arena.flashImpactLight(p, 0xfff1d6, 2.0);
    this.hitstop = 0.055;
    this.trauma = Math.min(1, this.trauma + 0.28);
    this.bloom = Math.min(0.8, this.bloom + 0.3);
    this.defPush.velocity += 1.1;
    this.defLean.velocity -= 2.2;
    this._kickCamera(eng.axis, 0.05);
    this._emit('parry');
  }

  // Shield-to-body shove: no blade contact, a dull heavy thud that rocks the defender back
  _bash(eng) {
    const p = this._contactPoint(eng, 0.6);
    this.arena.dust.emit(eng.mesh.position.x, 0.03, eng.mesh.position.z, 5, { spread: 0.2, speed: 0.9, size: 0.3, dir: eng.axis });
    this.arena.flashImpactLight(p, 0xffe9c8, 1.2);
    this.hitstop = 0.045;
    this.trauma = Math.min(1, this.trauma + 0.3);
    this.defPush.velocity += 2.2;
    this.defLean.velocity -= 3.2;
    this._kickCamera(eng.axis, 0.08);
    this._emit('bash');
  }

  _hit(eng) {
    if (eng.hit) return;
    eng.hit = true;
    const st = eng.style;
    const heavy = Boolean(st.heavy);
    const charge = Boolean(st.charge);
    const p = this._contactPoint(eng, heavy ? 0.76 : 0.68);
    const outDir = this.tmpV.copy(eng.axis).setY(0.25);
    const sp = this.sig.sparks;
    this.arena.sparks.emit(p, outDir, Math.round((heavy || eng.royal ? 54 : 40) * (sp.scale ?? 1)), {
      speed: (heavy ? 4.2 : 3.6) * (sp.speed ?? 1),
      spread: 0.85,
      up: 0.7,
      life: 0.45 * (sp.life ?? 1),
      palette: sp.palette,
      gravity: sp.gravity ?? 1,
      drag: sp.drag ?? 1.6,
    });
    this.arena.fx.spawnFlash(p, { size: heavy || eng.royal ? 0.6 : 0.45, life: 0.07, ...(this.sig.flash ? { color: this.sig.flash } : {}) });
    this.arena.flashImpactLight(p, this.sig.light ?? 0xffe2b0, heavy ? 3.6 : 3.0);
    this.arena.dust.emit(eng.mesh.position.x, 0.03, eng.mesh.position.z, heavy ? 10 : 6, {
      spread: 0.35, speed: heavy ? 1.1 : 0.8, size: 0.34, dir: eng.axis,
    });
    this.hitstop = charge ? 0.1 : heavy || eng.royal ? 0.11 : 0.085;
    this.trauma = Math.min(1, this.trauma + (heavy || eng.royal ? 0.75 : charge ? 0.7 : 0.55));
    this.bloom = Math.min(1.0, this.bloom + 0.55);
    this.fovPunch.velocity -= heavy ? 55 : 40;
    this._kickCamera(eng.axis, heavy || charge ? 0.16 : 0.12);

    const slide = charge ? 2.3 : heavy ? 1.55 : 1.25;
    const omega0 = charge ? 3.4 : heavy ? 3.0 : 2.5;
    eng.body = new ToppleBody(eng.mesh, eng.axis, eng.screenSign, {
      omega0,
      slide,
      theta0: Math.max(0.05, -this.defLean.value),
      onLand: (omega) => this._bodyLanded(eng, omega),
    });
    this._throwWeapon(eng);
    if (eng.royal) this._throwCrown(eng);
    this._emit(eng.royal ? 'royal-hit' : 'hit');
    if (this.sig.onHit) this.sig.onHit(this, eng, p);
  }

  _bodyLanded(eng, omega) {
    const m = eng.mesh;
    const reach = (m.userData.cardH || 1.1) * 0.55;
    const x = m.position.x + eng.axis.x * reach;
    const z = m.position.z + eng.axis.z * reach;
    this.arena.dust.emit(x, 0.02, z, 12, { spread: 0.7, speed: 1.0, size: 0.42, life: 0.9, rise: 0.25 });
    this.trauma = Math.min(1, this.trauma + clamp(omega * 0.05, 0.12, 0.3));
    this._emit('fall');
  }

  _throwWeapon(eng) {
    const white = eng.color === 'white';
    const steel = new THREE.MeshStandardMaterial({ color: white ? 0xe9eef5 : 0xa3acba, metalness: 0.95, roughness: 0.22, transparent: true });
    const brass = new THREE.MeshStandardMaterial({ color: 0xb8913a, metalness: 0.85, roughness: 0.35, transparent: true });
    const leather = new THREE.MeshStandardMaterial({ color: 0x2b1d14, roughness: 0.85, transparent: true });
    const sword = new THREE.Group();
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.5, 0.01), steel);
    blade.position.y = 0.29;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.02, 0.026), brass);
    guard.position.y = 0.03;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.09, 6), leather);
    grip.position.y = -0.025;
    sword.add(blade, guard, grip);
    sword.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const pos = eng.mesh.position.clone().setY(0.62).addScaledVector(eng.side, -0.08);
    const vel = eng.axis.clone().multiplyScalar(1.1 + Math.random() * 0.5).addScaledVector(eng.side, (Math.random() - 0.5) * 0.9);
    vel.y = 2.1 + Math.random() * 0.5;
    const spin = new THREE.Vector3(6 + Math.random() * 6, Math.random() * 4, 8 + Math.random() * 6);
    this.arena.fx.spawnDebris(sword, pos, vel, spin, {
      onBounce: (at, n, speed) => {
        if (speed > 0.8) {
          this.arena.sparks.emit(at, this.tmpV.set(0, 1, 0), n === 1 ? 6 : 3, { speed: 1.8, spread: 1.0, life: 0.22, width: 0.0045 });
          if (n === 1) this._emit('clatter');
        }
      },
    });
  }

  _throwCrown(eng) {
    const gold = new THREE.MeshStandardMaterial({ color: 0xf2c94c, metalness: 0.95, roughness: 0.2, emissive: 0x3a2600, transparent: true });
    const crown = new THREE.Group();
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.06, 18, 1, true), gold);
    crown.add(band);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.07, 5), gold);
      spike.position.set(Math.cos(a) * 0.1, 0.06, Math.sin(a) * 0.1);
      crown.add(spike);
    }
    crown.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const pos = eng.mesh.position.clone().setY((eng.mesh.userData.cardH || 1.4) * 0.95);
    const vel = eng.axis.clone().multiplyScalar(0.9).addScaledVector(eng.side, 0.35);
    vel.y = 2.6;
    this.arena.fx.spawnDebris(crown, pos, vel, new THREE.Vector3(5, 7, -4), {
      restitution: 0.45,
      settleFade: 0.9,
      onBounce: (at, n) => { if (n === 1) this._emit('crown'); },
    });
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
      this.arena.prepareFighter(this.attacker);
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
      if (this.t >= r.start && this.t < r.end) return r.scale;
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
    this._poseDefenders(dt);
    this._updateCamera(realDt, dt);

    this.trauma = Math.max(0, this.trauma - realDt * 1.7);
    this.bloom = Math.max(0, this.bloom - realDt * 3.2);
    const fadeIn = clamp01(this.t / 0.18);
    const fadeOut = 1 - clamp01((this.t - this.cameraReturn.start) / (this.cameraReturn.end - this.cameraReturn.start));
    this.focus = Math.min(fadeIn, fadeOut);

    const bodiesGone = this.engs.every((e) => !e.body || e.faded);
    const done = this.t >= this.endTime && bodiesGone;
    const seg = this._segment();
    const center = (seg.eng || this.engs[this.engs.length - 1]).center;
    return { done, timeScale: scale, focus: this.focus, center, impact: this.trauma, bloom: 0.22 * this.focus + this.bloom * 0.45 };
  }

  /** Every mesh the duel put on stage, for cleanup once it ends */
  meshes() {
    return [this.attacker, ...this.engs.map((e) => e.mesh)];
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

  _poseAttacker(dt) {
    const seg = this._segment();
    const m = this.attacker;
    const prevX = m.position.x;
    const prevZ = m.position.z;
    let leanTarget = 0;
    let lift = 0;
    let mode = 'idle';
    let strength = 0.8;
    let phase = this.arena.elapsedTotal * 1.6;
    let screenSign = seg.eng ? seg.eng.screenSign : this.lastScreenSign || 1;
    let opponent = seg.eng ? seg.eng.mesh.position : null;

    if (seg.kind === 'approach') {
      const eng = seg.eng;
      const u = clamp01((this.t - eng.approach.start) / (eng.approach.end - eng.approach.start));
      // Sprinters accelerate hard and plant; cavalry keeps accelerating into the hit
      const s = eng.style.charge ? 0.3 * u + 0.7 * u * u : easeInOutCubic(u);
      m.position.x = eng.from.x + (eng.readyPos.x - eng.from.x) * s;
      m.position.z = eng.from.z + (eng.readyPos.z - eng.from.z) * s;
      leanTarget = eng.style.charge ? 0.24 : 0.14;
      mode = this.moveMode;
      strength = 1.15;
    } else if (seg.kind === 'exchange' || seg.kind === 'hold') {
      const eng = seg.eng;
      const tt = seg.kind === 'exchange' ? this.t - eng.exchange.start : eng.style.duration;
      const pose = eng.style.pose(tt);
      m.position.x = eng.readyPos.x + eng.axis.x * pose.offset;
      m.position.z = eng.readyPos.z + eng.axis.z * pose.offset;
      lift = pose.lift || 0;
      leanTarget = seg.kind === 'hold' ? 0.04 : pose.lean;
      mode = seg.kind === 'hold' ? 'guard' : pose.mode;
      strength = seg.kind === 'hold' ? 0.5 : pose.strength;
      phase = pose.phase;
    } else if (seg.kind === 'walk') {
      const u = easeInOutCubic(clamp01((this.t - this.walk.start) / (this.walk.end - this.walk.start)));
      m.position.x = this.walkFrom.x + (this.finalW.x - this.walkFrom.x) * u;
      m.position.z = this.walkFrom.z + (this.finalW.z - this.walkFrom.z) * u;
      leanTarget = 0.06;
      mode = 'march';
      strength = 0.9;
      screenSign = this.arena.getScreenDir(this.finalW.x - this.walkFrom.x, this.finalW.z - this.walkFrom.z);
      opponent = null;
    } else {
      m.position.x = this.finalW.x;
      m.position.z = this.finalW.z;
      if (!this.remounted) {
        this.remounted = true;
        this.arena.remountFighter(m);
      }
      opponent = null;
    }
    this.lastScreenSign = screenSign;

    // Footfalls: stride length ~0.42 units; a short hop per step and grit on each plant
    const moved = Math.hypot(m.position.x - prevX, m.position.z - prevZ);
    if (seg.kind === 'approach' || seg.kind === 'walk') {
      const before = Math.floor(this.stride / Math.PI);
      this.stride += (moved / 0.42) * Math.PI;
      if (Math.floor(this.stride / Math.PI) !== before && seg.kind === 'approach') {
        if (this.sig.hooves) {
          // Hooves throw clods of grit backwards off each plant
          const back = this.tmpV.copy(seg.eng.axis).negate();
          this.arena.dust.emit(m.position.x, 0.02, m.position.z, 3, { spread: 0.18, speed: 0.9, size: 0.28, life: 0.65, opacity: 0.5, dir: back });
          this._emit('hoof');
        } else {
          this.arena.dust.emit(m.position.x, 0.02, m.position.z, 1, { spread: 0.12, speed: 0.35, size: 0.2, life: 0.5, opacity: 0.4 });
          this._emit('step');
        }
      }
      lift += Math.abs(Math.sin(this.stride)) * (this.moveMode === 'gallop' ? 0.07 : 0.03);
      phase = this.stride;
    }
    if (!this.remounted) m.position.y = FLOOR_Y + lift;

    const lean = this.lean.update(leanTarget, dt);
    m.userData.billboardGroup.rotation.z = -lean * screenSign;
    if (opponent) this.arena.orientStandeeForCombat(m, opponent, 0.5);
    else this.arena.orientStandeeTowardCamera(m);
    const dirSign = strength < 0 ? -screenSign : screenSign;
    this.arena.deformWarriorMesh(m, mode, phase, dirSign, Math.abs(strength));

    // Fast movers leave a brief smear of after-images, like a slow shutter catching them
    const g = this.sig.ghost;
    const fast = (g === 'approach' && seg.kind === 'approach' && this.t > seg.eng.approach.start + 0.08)
      || (g === 'swing' && seg.kind === 'exchange' && mode === 'swing' && Math.abs(strength) > 0.6)
      || (seg.kind === 'exchange' && seg.eng.style.charge);
    this.ghostTimer -= dt;
    if (fast && this.ghostTimer <= 0 && m.userData.cardMesh) {
      this.ghostTimer = 0.024;
      this.arena.fx.spawnGhost(m.userData.cardMesh, { opacity: 0.22, life: 0.085 });
    }
  }

  _poseDefenders(dt) {
    for (const eng of this.engs) {
      const m = eng.mesh;
      if (eng.body) {
        eng.body.update(dt);
        const fallK = clamp01(eng.body.theta / (Math.PI / 2));
        this.arena.deformWarriorMesh(m, fallK < 0.45 ? 'hit' : 'collapse', fallK * Math.PI, -eng.screenSign, 1.2);
        if (eng.body.landed && eng.body.restTime > 0.2 && !eng.faded) {
          const k = clamp01((eng.body.restTime - 0.2) / 0.25);
          this.arena.setStandeeOpacity(m, 1 - k);
          m.position.y -= 0.03 * k;
          if (k >= 1) {
            eng.faded = true;
            m.visible = false;
          }
        }
        continue;
      }
      // Waiting defender: square up, brace with a half step back as the attacker closes in
      const closing = clamp01((this.t - (eng.approach.end - 0.18)) / 0.18);
      const brace = 0.07 * easeOutQuad(closing);
      const push = this.defPush.update(0, dt);
      const off = brace + push * 0.06;
      m.position.x = eng.defBase.x + eng.axis.x * off;
      m.position.z = eng.defBase.z + eng.axis.z * off;
      m.position.y = eng.ready ? FLOOR_Y : 0.03;
      const lean = this.defLean.update(-0.06 * closing, dt);
      m.userData.billboardGroup.rotation.z = lean * eng.screenSign;
      this.arena.orientStandeeForCombat(m, this.attacker.position, 0.5);
      this.arena.deformWarriorMesh(m, 'guard', this.arena.elapsedTotal * 2.4, -eng.screenSign, 0.6 + 0.5 * closing);
    }
  }

  _updateCamera(realDt, dt) {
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
      fov = this.camFrom.fov + (fov - this.camFrom.fov) * u;
    } else if (seg.kind === 'exchange' || seg.kind === 'hold') {
      const eng = seg.eng;
      this._profileShot(eng, this.camShot);
      const span = this.walk.start - eng.exchange.start;
      const k = clamp01((this.t - eng.exchange.start) / Math.max(0.1, span));
      // Slow push-in, then drift to follow the falling body
      pos.copy(this.camShot.pos).lerp(this.camShot.target, 0.1 * k);
      target.copy(this.camShot.target);
      // Settle any remaining camera travel from the approach without a jump
      const settle = easeOutCubic(clamp01((this.t - eng.exchange.start) / 0.1));
      pos.lerpVectors(this.camFrom.pos, pos, settle);
      target.lerpVectors(this.camFrom.target, target, settle);
      if (eng.body) {
        const bodyMid = this.tmpV.copy(eng.mesh.position).setY(0.4);
        target.lerp(bodyMid, 0.3 * clamp01(eng.body.theta));
        pos.addScaledVector(eng.axis, 0.18 * clamp01(eng.body.theta));
      }
      // Royal finish: camera sinks lower for a hero angle on the fallen King
      if (eng.royal && eng.hit) pos.y -= 0.12 * clamp01((this.t - eng.hitTime) / 0.4);
    } else {
      const span = this.cameraReturn.end - this.cameraReturn.start;
      const u = easeInOutCubic(clamp01((this.t - this.cameraReturn.start) / span));
      pos.lerpVectors(this.camFrom.pos, this.cfg.savedCamPos, u);
      target.lerpVectors(this.camFrom.target, this.cfg.savedTarget, u);
      fov = this.camFrom.fov + (arena.baseFov - this.camFrom.fov) * u;
    }

    // Operator feel: gentle handheld sway, a physical kick along the blow, and trauma shake
    const tt = this.real;
    const sway = this.focus;
    const kx = this.kick[0].update(0, realDt);
    const ky = this.kick[1].update(0, realDt);
    const kz = this.kick[2].update(0, realDt);
    const shake = this.trauma * this.trauma;
    const shakeOffset = new THREE.Vector3(
      smoothNoise(tt * 26, 1) * 0.06 * shake + smoothNoise(tt * 1.6, 7) * 0.018 * sway + kx,
      smoothNoise(tt * 29, 2) * 0.05 * shake + smoothNoise(tt * 1.2, 8) * 0.012 * sway + ky,
      smoothNoise(tt * 23, 3) * 0.06 * shake + smoothNoise(tt * 1.4, 9) * 0.018 * sway + kz
    );
    this.lastShake = shakeOffset.clone();
    arena.camera.position.copy(pos).add(shakeOffset);
    arena.controls.target.copy(target).addScaledVector(shakeOffset, 0.45);

    const punch = this.fovPunch.update(0, realDt);
    const finalFov = fov + punch;
    if (Math.abs(arena.camera.fov - finalFov) > 0.01) {
      arena.camera.fov = finalFov;
      arena.camera.updateProjectionMatrix();
    }
  }
}
