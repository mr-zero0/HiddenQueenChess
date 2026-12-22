/**
 * Statue-warrior battles: the marble pieces come alive as armoured statues (warriors.js) and
 * fight with their weapons. The attacker closes in (walking, or galloping for the knight), trades
 * blows that the defender parries with shield or blade (steel on steel, sparks), then lands the
 * killing blow: the victim reels, cracks race across the stone in slow motion, and it bursts into
 * marble fragments while its weapon and shield clatter onto the board.
 *
 * Built on MarbleDuelDirector (marbleduel.js): same timeline, camera, slow motion, cracks,
 * shatter physics and interface; this adds the warriors' rigs, choreography and loose weapons.
 */
import * as THREE from 'three';
import { MarbleDuelDirector } from './marbleduel.js';
import { KITS, blendPose, kitPose, makePose, weaponPoint } from './warriors.js';

const FLOOR_Y = 0.03;
const DAIS_Y = -0.8;
const BOARD_HALF = 4.6;
const GRAVITY = 6.0;
const UP = new THREE.Vector3(0, 1, 0);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => clamp(v, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const EASE = {
  in: (t) => t * t * t,
  out: (t) => 1 - Math.pow(1 - t, 3),
  io: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  lin: (t) => t,
};

/* ------------------------------------------------------------------------------------------------
 * Choreography. keys: poses for the attacker (overrides of its kit's guard, warriors.js), each
 * reached at time t with easing e ('in' = accelerating into a blow, 'out' = recovering).
 * hits: blows; 'chip' blows are parried, the 'final' one lands. point: which part of the weapon
 * makes contact. pose(tt): rigid root motion (offset along the line of attack).
 * --------------------------------------------------------------------------------------------- */
const lunge = (start, end, amount) => (tt) => ({ offset: amount * EASE.io(clamp01((tt - start) / (end - start))) });

const STYLES = {
  // Pawn: two spear thrusts over the shield; the first is caught on the shield, the second runs home
  spear: {
    readyDist: 1.0, duration: 0.72, move: 'walk', react: 'burst', power: 1.15, fx: 'thrust', crackDelay: 0.1,
    hits: [{ at: 0.2, kind: 'chip', point: 'tip' }, { at: 0.48, kind: 'final', point: 'tip' }],
    pose: lunge(0.4, 0.5, 0.08),
    keys: [
      { t: 0, p: {} },
      { t: 0.12, e: 'out', p: { grip: [-0.13, 0.66, -0.08], lean: 0.02, twist: 0.15 } },
      { t: 0.2, e: 'in', p: { grip: [-0.1, 0.7, 0.04], aim: [0.02, 0.1, 1], lean: 0.2, twist: -0.12, pel: [0, 0.45, 0.04] } },
      { t: 0.33, e: 'out', p: {} },
      { t: 0.41, e: 'out', p: { grip: [-0.14, 0.68, -0.1], aim: [0.05, 0.18, 1], twist: 0.25, lean: 0.05 } },
      { t: 0.48, e: 'in', p: { grip: [-0.08, 0.71, 0.28], aim: [0, 0.06, 1], lean: 0.32, twist: -0.2, pel: [0, 0.43, 0.09], fl: [0.08, 0.045, 0.27], fr: [-0.07, 0.045, -0.1] } },
      { t: 0.72, e: 'out', p: { grip: [-0.09, 0.7, 0.24], aim: [0, 0.1, 1], lean: 0.25, twist: -0.15, pel: [0, 0.44, 0.08], fl: [0.08, 0.045, 0.27] } },
    ],
    finisher: [4, 5, 6],
  },
  // Knight: a full-tilt lance charge; the victim is hurled away and the horse rears in triumph
  lance: {
    readyDist: 1.75, duration: 0.7, move: 'gallop', react: 'launch', power: 1.5, fx: 'ram', crackDelay: 0.05,
    launch: 2.3,
    hits: [{ at: 0.26, kind: 'final', point: 'tip' }],
    pose(tt) {
      if (tt < 0.26) return { offset: 0.78 * (tt / 0.26) };
      return { offset: 0.78 + 0.5 * EASE.out(clamp01((tt - 0.26) / 0.26)) };
    },
    rear: (tt) => (tt < 0.44 ? 0 : Math.sin(clamp01((tt - 0.44) / 0.26) * Math.PI) * 0.75),
    keys: [
      { t: 0, p: {} },
      { t: 0.2, e: 'io', p: { lean: 0.26, grip: [-0.11, 0.6, 0.06], aim: [0.02, 0.0, 1] } },
      { t: 0.26, e: 'in', p: { lean: 0.32, grip: [-0.11, 0.6, 0.1], aim: [0.02, 0.0, 1] } },
      { t: 0.42, e: 'out', p: { lean: 0.05, grip: [-0.12, 0.7, 0.05], aim: [0.05, 0.6, 0.8] } },
      { t: 0.7, e: 'io', p: { lean: -0.1, grip: [-0.13, 0.86, 0.02], aim: [0.04, 0.95, 0.3] } },
    ],
    finisher: [1, 2, 3],
  },
  // Bishop: a forehand blow knocked aside, then the mace comes down overhead and splits the stone
  mace: {
    readyDist: 0.72, duration: 0.66, move: 'walk', react: 'split', power: 1.1, fx: 'cleave', crackDelay: 0.1,
    hits: [{ at: 0.2, kind: 'chip', point: 'strike' }, { at: 0.42, kind: 'final', point: 'strike', high: true }],
    pose: lunge(0.32, 0.44, 0.06),
    keys: [
      { t: 0, p: {} },
      { t: 0.12, e: 'out', p: { grip: [-0.25, 0.82, -0.02], aim: [-0.55, 0.75, -0.35], twist: 0.45, lean: 0.05 } },
      { t: 0.2, e: 'in', p: { grip: [0.0, 0.76, 0.24], aim: [0.6, 0.35, 0.7], twist: -0.35, lean: 0.15 } },
      { t: 0.3, e: 'out', p: { grip: [-0.07, 0.98, -0.02], aim: [0, 0.55, -0.85], twist: 0.1, lean: -0.12, pel: [0, 0.48, -0.02] } },
      { t: 0.42, e: 'in', p: { grip: [-0.05, 0.74, 0.3], aim: [0, 0.35, 1], lean: 0.3, pel: [0, 0.44, 0.06], fr: [-0.075, 0.045, 0.08] } },
      { t: 0.5, e: 'out', p: { grip: [-0.05, 0.56, 0.3], aim: [0, -0.5, 0.85], lean: 0.42, pel: [0, 0.43, 0.07], fr: [-0.075, 0.045, 0.08] } },
      { t: 0.66, e: 'out', p: { grip: [-0.07, 0.62, 0.26], aim: [0, 0.2, 1], lean: 0.25, pel: [0, 0.45, 0.05], fr: [-0.075, 0.045, 0.08] } },
    ],
    finisher: [3, 4, 5],
  },
  // Rook: winds the war hammer right round and sweeps it through; the victim is sent flying
  hammer: {
    readyDist: 0.86, duration: 0.64, move: 'walk', react: 'launch', power: 1.4, fx: 'ram', crackDelay: 0.05,
    launch: 1.8,
    hits: [{ at: 0.34, kind: 'final', point: 'face' }],
    pose: lunge(0.24, 0.36, 0.05),
    keys: [
      { t: 0, p: {} },
      { t: 0.24, e: 'out', p: { grip: [-0.2, 0.72, -0.1], aim: [-0.75, 0.45, -0.45], twist: 0.75, lean: 0.05, pel: [0, 0.45, -0.03], fl: [0.09, 0.045, 0.14] } },
      { t: 0.34, e: 'in', p: { grip: [0.02, 0.68, 0.26], aim: [0.15, 0.25, 1], twist: -0.3, lean: 0.22, pel: [0, 0.44, 0.05], fl: [0.09, 0.045, 0.14] } },
      { t: 0.44, e: 'out', p: { grip: [0.16, 0.64, 0.12], aim: [0.9, 0.15, -0.25], twist: -0.8, lean: 0.2, fl: [0.09, 0.045, 0.14] } },
      { t: 0.64, e: 'io', p: { grip: [0.05, 0.6, 0.16], aim: [0.6, 0.6, 0.3], twist: -0.4, lean: 0.1, fl: [0.09, 0.045, 0.12] } },
    ],
    finisher: [1, 2, 3],
  },
  // Queen: a flurry of cuts, both parried, then a lunging thrust through the guard
  sword: {
    readyDist: 0.8, duration: 0.7, move: 'walk', react: 'burst', power: 1.3, fx: 'thrust', crackDelay: 0.1,
    hits: [{ at: 0.14, kind: 'chip', point: 'strike' }, { at: 0.3, kind: 'chip', point: 'strike' }, { at: 0.48, kind: 'final', point: 'tip' }],
    pose: lunge(0.39, 0.5, 0.07),
    keys: [
      { t: 0, p: {} },
      { t: 0.07, e: 'out', p: { grip: [-0.2, 0.88, 0.06], aim: [-0.6, 0.65, -0.25], twist: 0.35 } },
      { t: 0.14, e: 'in', p: { grip: [0.04, 0.72, 0.27], aim: [0.75, 0.1, 0.65], twist: -0.3, lean: 0.15 } },
      { t: 0.22, e: 'out', p: { grip: [0.1, 0.86, 0.12], aim: [0.6, 0.7, -0.15], twist: -0.4 } },
      { t: 0.3, e: 'in', p: { grip: [-0.08, 0.7, 0.28], aim: [-0.7, 0.05, 0.7], twist: 0.25, lean: 0.15 } },
      { t: 0.39, e: 'out', p: { grip: [-0.13, 0.77, 0.0], aim: [0.05, 0.12, 1], twist: 0.35, lean: 0.0, fr: [-0.07, 0.045, 0.06] } },
      { t: 0.48, e: 'in', p: { grip: [-0.06, 0.76, 0.34], aim: [0.02, 0.02, 1], lean: 0.32, twist: -0.15, pel: [0, 0.43, 0.09], fr: [-0.07, 0.045, 0.3], fl: [0.075, 0.045, -0.1] } },
      { t: 0.7, e: 'out', p: { grip: [-0.07, 0.75, 0.3], aim: [0.02, 0.08, 1], lean: 0.25, pel: [0, 0.44, 0.08], fr: [-0.07, 0.045, 0.3], fl: [0.075, 0.045, -0.1] } },
    ],
    finisher: [5, 6, 7],
  },
  // King: a diagonal cut beaten aside, then the executioner's two-handed chop
  greatsword: {
    readyDist: 0.85, duration: 0.72, move: 'walk', react: 'crush', power: 1.25, fx: 'crush', crackDelay: 0.1,
    hits: [{ at: 0.2, kind: 'chip', point: 'strike' }, { at: 0.44, kind: 'final', point: 'strike', high: true }],
    pose: lunge(0.32, 0.46, 0.06),
    keys: [
      { t: 0, p: {} },
      { t: 0.12, e: 'out', p: { grip: [-0.18, 0.95, 0.0], aim: [-0.45, 0.6, -0.65], twist: 0.4 } },
      { t: 0.2, e: 'in', p: { grip: [0.05, 0.68, 0.27], aim: [0.6, -0.05, 0.8], twist: -0.3, lean: 0.18 } },
      { t: 0.32, e: 'out', p: { grip: [-0.04, 1.0, -0.02], aim: [0, 0.35, -0.95], lean: -0.15, pel: [0, 0.48, -0.02] } },
      { t: 0.44, e: 'in', p: { grip: [-0.03, 0.74, 0.3], aim: [0, 0.3, 1], lean: 0.35, pel: [0, 0.43, 0.07], fr: [-0.075, 0.045, 0.1] } },
      { t: 0.54, e: 'out', p: { grip: [-0.03, 0.5, 0.3], aim: [0, -0.6, 0.8], lean: 0.45, pel: [0, 0.42, 0.08], fr: [-0.075, 0.045, 0.1] } },
      { t: 0.72, e: 'out', p: { grip: [-0.04, 0.55, 0.28], aim: [0, -0.3, 1], lean: 0.3, pel: [0, 0.44, 0.06], fr: [-0.075, 0.045, 0.1] } },
    ],
    finisher: [3, 4, 5],
  },
};

// Cutting down a blocker on the way to a mating blow: the weapon's finishing blow, fast
const STRIKE = { duration: 0.34, at: [0.07, 0.14, 0.34], react: 'burst', power: 1.2, fx: 'thrust', crackDelay: 0.06 };

const STYLE_FOR_TYPE = { pawn: 'spear', knight: 'lance', bishop: 'mace', rook: 'hammer', queen: 'sword', king: 'greatsword' };

function strikeStyle(weaponKey) {
  const src = STYLES[weaponKey];
  const [a, b, c] = src.finisher;
  const shift = (k, t) => ({ ...src.keys[k], t });
  const finalHit = src.hits[src.hits.length - 1];
  return {
    ...src,
    ...STRIKE,
    react: src.react === 'launch' ? 'launch' : STRIKE.react,
    fx: src.fx,
    hits: [{ ...finalHit, at: STRIKE.at[1] }],
    keys: [{ t: 0, p: {} }, shift(a, STRIKE.at[0]), shift(b, STRIKE.at[1]), shift(c, STRIKE.at[2])],
    pose: weaponKey === 'lance'
      ? (tt) => ({ offset: tt < 0.14 ? 0.7 * (tt / 0.14) : 0.7 + 0.35 * EASE.out(clamp01((tt - 0.14) / 0.2)) })
      : lunge(0.06, 0.15, 0.05),
    rear: null,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Pose tracks
 * --------------------------------------------------------------------------------------------- */
function buildTrack(keys) {
  const out = [];
  let last = -Infinity;
  for (const k of keys) {
    const t = Math.max(k.t, last + 0.001);
    out.push({ t, e: EASE[k.e || 'io'], pose: k.pose });
    last = t;
  }
  return out;
}

function evalTrack(track, tt, out) {
  if (tt <= track[0].t) return blendPose(out, track[0].pose, track[0].pose, 0);
  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i];
    const b = track[i + 1];
    if (tt < b.t) return blendPose(out, a.pose, b.pose, b.e((tt - a.t) / (b.t - a.t)));
  }
  const l = track[track.length - 1].pose;
  return blendPose(out, l, l, 0);
}

function attackTrack(type, style) {
  const guard = KITS[type]?.guard || KITS.pawn.guard;
  return buildTrack(style.keys.map((k) => ({ t: k.t, e: k.e, pose: makePose(guard, k.p) })));
}

// The defender answers each blow: a parry for the ones it catches, a late guard and a reeling
// stagger for the one that lands
function defenceTrack(type, hits) {
  const G = kitPose(type, 'guard');
  const B = kitPose(type, 'block');
  const BH = kitPose(type, 'blockHigh');
  const R = kitPose(type, 'recoil');
  const keys = [{ t: 0, pose: G }];
  for (const h of hits) {
    const blk = h.high ? BH : B;
    if (h.kind === 'chip') {
      keys.push({ t: h.at - 0.09, pose: G }, { t: h.at - 0.015, e: 'out', pose: blk }, { t: h.at + 0.05, pose: blk }, { t: h.at + 0.16, pose: G });
    } else {
      const late = blendPose(makePose(), G, blk, 0.6);
      keys.push({ t: h.at - 0.08, pose: G }, { t: h.at - 0.005, e: 'out', pose: late }, { t: h.at + 0.1, e: 'out', pose: R }, { t: h.at + 5, pose: R });
    }
  }
  return buildTrack(keys);
}

/* ------------------------------------------------------------------------------------------------
 * The director
 * --------------------------------------------------------------------------------------------- */
export class WarriorDuelDirector extends MarbleDuelDirector {
  constructor(arena, cfg) {
    super(arena, cfg);
    this._P = makePose();
    this._Pv = makePose();
    this.loose = [];
    this.gaitW = 0;
    this.prevPos = this.attacker.position.clone();
    this._prevTipNdc = null;
    this.horsePhase = 0;
    this._lastContact = null;
    // the pieces come alive: a breath of marble dust as each statue stirs
    for (const m of [this.attacker, ...this.engs.map((e) => e.mesh)]) {
      arena.dust.emit(m.position.x, 0.05, m.position.z, 6, { spread: 0.25, speed: 0.5, size: 0.35, life: 0.9, rise: 0.2, opacity: 0.4 });
      m.userData.rig?.apply();
      m.userData.horse?.apply();
    }
  }

  _styleTable() {
    // the director resolves styles per engagement; this table backs the base class lookups
    const table = { ...STYLES };
    for (const k of Object.keys(STYLES)) table[`strike:${k}`] = strikeStyle(k);
    return table;
  }

  _weaponKey() {
    return STYLE_FOR_TYPE[this.cfg.morphTo || this.attackerType] || 'sword';
  }

  _styleFor(e) {
    const key = this._weaponKey();
    if (e.style === 'thrust' || e.style === 'charge') return `strike:${key}`;
    return key;
  }

  _buildTimeline() {
    super._buildTimeline();
    const atkType = this.cfg.morphTo || this.attackerType;
    for (const eng of this.engs) {
      eng.atkTrack = attackTrack(atkType, eng.style);
      eng.vType = eng.mesh.userData.pieceType;
      eng.defTrack = defenceTrack(eng.vType, eng.style.hits);
    }
    if (this.cfg.revert) {
      this.events.push({ time: this.walk.end, fn: () => this._revert() });
      this.events.sort((a, b) => a.time - b.time);
    }
  }

  // on its new square the victor stiffens back into a chess piece in a breath of marble dust
  _revert() {
    if (this.reverted) return;
    this.reverted = true;
    const p = this.attacker.position;
    const next = this.cfg.revert(this.attacker);
    if (!next) return;
    this.attacker = next;
    const a = this.arena;
    a.dust.emit(p.x, 0.25, p.z, 10, { spread: 0.22, speed: 0.6, size: 0.42, life: 1.0, rise: 0.25, opacity: 0.5 });
    a.dust.emit(p.x, 0.04, p.z, 8, { spread: 0.3, speed: 0.9, size: 0.3, life: 0.8, opacity: 0.4 });
    a.fx.spawnFlash(new THREE.Vector3(p.x, 0.45, p.z), { size: 0.7, life: 0.12, color: [2.6, 2.4, 2.1] });
    this._emit('land');
  }

  _contact(eng, height) {
    return this._lastContact ? this._lastContact.clone() : super._contact(eng, height);
  }

  _hit(eng, h, i) {
    const a = this.arena;
    this._lastContact = weaponPoint(this.attacker, h.point || 'strike');
    const p = this._lastContact;
    if (h.kind === 'chip') {
      // parried: steel rings on steel (or the shield), sparks shower, both are jolted
      const dir = this.tmpV.copy(eng.axis).negate().setY(0.45);
      a.sparks.emit(p, dir, 26, { speed: 3.0, spread: 1.0, up: 0.7, life: 0.3, width: 0.005, palette: 'fire' });
      a.sparks.emit(p, eng.side, 10, { speed: 2.2, spread: 0.8, life: 0.22, width: 0.004, palette: 'gold' });
      a.fx.spawnFlash(p, { size: 0.4, life: 0.06 });
      a.flashImpactLight(p, 0xffe0b0, 2.6);
      eng.push.velocity += 1.4;
      this.hitstop = 0.07;
      this.trauma = Math.min(1, this.trauma + 0.38);
      this.bloom = Math.min(1, this.bloom + 0.35);
      this.fovPunch.velocity -= 18;
      this._kickCamera(eng.axis, 0.08);
      eng.mesh.userData.rig?.playClip?.('block', { loop: false, fade: 0.08 });
      this._emit('parry');
      return;
    }
    eng.mesh.userData.rig?.playClip?.('recoil', { loop: false, fade: 0.08 });
    this._emit('hit');
    super._hit(eng, h, i);
    if (eng.style.launch && eng.body?.kind === 'fly') {
      eng.body.v.copy(eng.axis).multiplyScalar(eng.style.launch).setY(1.6);
    }
  }

  // the victim's arms go flying: weapon and shield fall free and clatter onto the board
  _onBreak(eng) {
    const rig = eng.mesh.userData.rig;
    if (!rig) return;
    for (const obj of [rig.weapon, rig.shield]) {
      if (!obj || !obj.parent) continue;
      obj.updateWorldMatrix(true, true);
      this.group.attach(obj);
      const isShield = obj === rig.shield;
      const ends = isShield
        ? [new THREE.Vector3(0, 0.12, 0.03), new THREE.Vector3(0, -0.16, 0.03), new THREE.Vector3(0.1, 0, 0.03), new THREE.Vector3(-0.1, 0, 0.03)]
        : [new THREE.Vector3(0, obj.userData.tip || 0.4, 0), new THREE.Vector3(0, -0.12, 0)];
      this.loose.push({
        obj,
        shield: isShield,
        ends,
        v: eng.axis.clone().multiplyScalar(rand(0.6, 1.3)).add(new THREE.Vector3(rand(-0.4, 0.4), rand(0.9, 1.6), rand(-0.4, 0.4))),
        w: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(rand(5, 10)),
        landed: false,
        sleep: false,
      });
    }
  }

  _updateLoose(dt) {
    if (!this.loose.length || dt <= 0) return;
    const e = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const axis = new THREE.Vector3();
    for (const L of this.loose) {
      if (L.sleep) continue;
      const o = L.obj;
      L.v.y -= GRAVITY * dt;
      o.position.addScaledVector(L.v, dt);
      const wl = L.w.length();
      if (wl > 1e-4) o.quaternion.premultiply(q.setFromAxisAngle(axis.copy(L.w).divideScalar(wl), wl * dt));
      o.updateMatrix();
      let lowest = Infinity;
      for (const p of L.ends) lowest = Math.min(lowest, e.copy(p).applyMatrix4(o.matrix).y);
      const onBoard = Math.abs(o.position.x) < BOARD_HALF && Math.abs(o.position.z) < BOARD_HALF;
      const floor = (onBoard ? FLOOR_Y : DAIS_Y) + 0.012;
      if (lowest < floor) {
        o.position.y += floor - lowest;
        if (L.v.y < -0.4) {
          L.v.y *= -0.28;
          L.v.x *= 0.55;
          L.v.z *= 0.55;
          L.w.multiplyScalar(0.45);
          if (!L.landed) {
            L.landed = true;
            this._emit('clatter');
          }
        } else {
          L.v.y = Math.max(0, L.v.y);
          const f = Math.max(0, 1 - 7 * dt);
          L.v.x *= f;
          L.v.z *= f;
          L.w.multiplyScalar(Math.max(0, 1 - 9 * dt));
          // settle flat: a blade lies along the board, a shield on its face
          const local = L.shield ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
          const cur = local.applyQuaternion(o.quaternion);
          const goal = L.shield ? new THREE.Vector3(0, Math.sign(cur.y) || 1, 0) : cur.clone().setY(0).normalize();
          if (goal.lengthSq() > 0.5) {
            q.setFromUnitVectors(cur, goal);
            o.quaternion.premultiply(new THREE.Quaternion().slerp(q, Math.min(1, dt * 7)));
          }
          if (Math.hypot(L.v.x, L.v.z) < 0.02 && L.w.lengthSq() < 0.05 && cur.angleTo(goal) < 0.05) L.sleep = true;
        }
      }
    }
  }

  _poseAttacker(dt) {
    super._poseAttacker(dt);
    const m = this.attacker;
    const rig = m.userData.rig;
    if (!rig) return;
    const seg = this._segment();
    const moved = Math.hypot(m.position.x - this.prevPos.x, m.position.z - this.prevPos.z);
    this.prevPos.copy(m.position);
    const speed = dt > 1e-5 ? moved / dt : 0;
    const P = this._P;
    let tt = 0;
    if ((seg.kind === 'exchange' || seg.kind === 'hold') && seg.eng.atkTrack) {
      tt = seg.kind === 'exchange' ? this.t - seg.eng.exchange.start : seg.eng.style.duration;
      evalTrack(seg.eng.atkTrack, tt, P);
    } else {
      const g = this._guard?.type === m.userData.pieceType ? this._guard.pose : (this._guard = { type: m.userData.pieceType, pose: kitPose(m.userData.pieceType, 'guard') }).pose;
      blendPose(P, g, g, 0);
      // after the blow: ease out of the follow-through rather than snapping back to guard
      if (this._prevP && this._prevType === m.userData.pieceType) blendPose(P, this._prevP, P, Math.min(1, dt * 9));
    }
    this._prevP = blendPose(this._prevP || makePose(), P, P, 0);
    this._prevType = m.userData.pieceType;
    const walking = seg.kind === 'approach' || seg.kind === 'walk';
    this.gaitW += ((walking ? 1 : 0) - this.gaitW) * Math.min(1, dt * 10);
    const horse = m.userData.horse;
    if (horse) {
      // gallop from the approach right through the charge
      this.horsePhase += moved / 0.62;
      horse.phase = this.horsePhase;
      horse.gait += (clamp01(speed / 1.6) - horse.gait) * Math.min(1, dt * 8);
      const style = seg.eng?.style;
      horse.rear = seg.kind === 'exchange' && style?.rear ? style.rear(tt) : Math.max(0, horse.rear - dt * 2);
      horse.apply();
    } else if (this.gaitW > 0.01) {
      // a marching stride: feet swing and plant in turn, the body rises and falls over them
      const w = this.gaitW;
      const ph = this.stride;
      const s = 0.16;
      P.fl[2] += Math.sin(ph) * s * w;
      P.fl[1] += Math.max(0, Math.cos(ph)) * 0.06 * w;
      P.fr[2] -= Math.sin(ph) * s * w;
      P.fr[1] += Math.max(0, -Math.cos(ph)) * 0.06 * w;
      P.fl[0] = lerp(P.fl[0], 0.065, w);
      P.fr[0] = lerp(P.fr[0], -0.065, w);
      P.pel[1] += (Math.abs(Math.cos(ph)) * 0.015 - 0.01) * w;
      P.twist += Math.sin(ph) * 0.1 * w;
      P.lean += 0.1 * w;
    }
    rig.apply(P);
    if (rig.mixer) {
      if (walking) rig.playClip?.('walk', { loop: true, fade: 0.12 });
      else if (seg.kind === 'exchange') rig.playClip?.('attack', { loop: false, fade: 0.1 });
      else rig.playClip?.('idle', { loop: true, fade: 0.18 });
      rig.updateMixer?.(dt);
    }
    // Track weapon-tip velocity in screen space to drive brief directional swing motion blur
    if (seg.kind === 'exchange' && dt > 1e-4 && this.attacker.userData.rig?.weapon) {
      const tipW = weaponPoint(this.attacker, 'tip');
      tipW.project(this.arena.camera);
      if (this._prevTipNdc) {
        const dx = tipW.x - this._prevTipNdc.x;
        const dy = tipW.y - this._prevTipNdc.y;
        const spd = Math.hypot(dx, dy) / dt;
        if (spd > 2.2) {
          this.blurDir.set(dx, dy).normalize();
          const amt = clamp((spd - 2.2) / 7.5, 0, 0.85);
          this.motionBlur = Math.max(this.motionBlur, amt);
        }
      }
      (this._prevTipNdc ||= new THREE.Vector3()).copy(tipW);
    } else {
      this._prevTipNdc = null;
    }
  }

  _poseVictims(dt) {
    super._poseVictims(dt);
    const P = this._Pv;
    for (const eng of this.engs) {
      if (eng.broken) continue;
      const rig = eng.mesh.userData.rig;
      if (!rig || !eng.defTrack) continue;
      evalTrack(eng.defTrack, this.t - eng.exchange.start, P);
      rig.apply(P);
      rig.updateMixer?.(dt);
      const horse = eng.mesh.userData.horse;
      if (horse) {
        horse.gait = 0;
        // the horse shies and rears when its rider is struck
        const struck = this.t > eng.finalHit ? clamp01((this.t - eng.finalHit) / 0.15) : 0;
        horse.rear = 0.35 * struck;
        horse.phase += dt * 0.3;
        horse.apply();
      }
    }
    this._updateLoose(dt);
    if (this.t > this.fadeStart && this.loose.length) {
      const k = clamp01((this.t - this.fadeStart) / 0.5);
      for (const L of this.loose) {
        L.obj.traverse((o) => {
          if (o.isMesh && o.material) {
            if (!o.material.transparent && k > 0) {
              o.material.transparent = true;
              o.material.needsUpdate = true;
            }
            o.material.opacity = 1 - k;
          }
        });
      }
    }
  }

  dispose() {
    const later = (fn) => (this.arena.deferDispose ? this.arena.deferDispose(fn) : fn());
    for (const L of this.loose) {
      this.group.remove(L.obj);
      const mats = new Set();
      L.obj.traverse((o) => o.isMesh && mats.add(o.material));
      later(() => mats.forEach((mat) => mat.dispose()));
    }
    this.loose = [];
    super.dispose();
  }
}

export { STYLES as WARRIOR_STYLES };
