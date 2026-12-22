/**
 * Hidden Queen Chess — 3D Responsive Web Controller
 * Connects FastAPI /api/game/* backend to the Three.js Arena3D battlefield,
 * handles piece selection tooltips, camera presets, clocks, and combat audio.
 */
import { Arena3D } from '/static/scene3d.js';

/**
 * Physically-inspired combat foley, synthesised on the fly (no samples to download):
 * - steel rings with inharmonic partials of a struck blade (bar modes), higher modes dying faster
 * - filtered-noise air for sword swings, low thumps for bodies and armour, gritty transients
 * - a short generated room reverb so everything sits in the same stone hall
 */
class CombatAudio {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.master = null;
    this.reverbSend = null;
    this.convolver = null;
    this.noiseBuffer = null;
    this.samples = new Map();
    this._samplesPromise = null;
  }

  ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this._buildGraph();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch((err) => console.warn('Audio resume blocked', err));
    }
    return this.ctx;
  }

  _buildGraph() {
    const ctx = this.ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.003;
    comp.release.value = 0.14;
    comp.connect(ctx.destination);
    // Warm acoustic roll-off so stone and steel sit naturally in a real hall (no harsh digital fizz)
    const warmth = ctx.createBiquadFilter();
    warmth.type = 'lowpass';
    warmth.frequency.value = 7200;
    warmth.Q.value = 0.5;
    warmth.connect(comp);
    this.master = ctx.createGain();
    this.master.gain.value = 0.92;
    this.master.connect(warmth);

    // Stone-hall impulse: subtle early wall reflections + dark decaying tail, ~1.15 s
    const len = Math.floor(ctx.sampleRate * 1.15);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    const early = [0.014, 0.029, 0.047, 0.071];
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        lp += ((Math.random() * 2 - 1) - lp) * (0.48 - 0.34 * t);
        d[i] = lp * Math.pow(1 - t, 2.9);
      }
      early.forEach((sec, k) => {
        const idx = Math.floor((sec + ch * 0.004) * ctx.sampleRate);
        if (idx < len) d[idx] += (0.35 - k * 0.06) * (ch === 0 ? 1 : -1);
      });
    }
    const verb = ctx.createConvolver();
    verb.buffer = ir;
    this.convolver = verb;
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.3;
    this.reverbSend.connect(verb);
    verb.connect(this.master);

    const nLen = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, nLen, ctx.sampleRate);
    const nd = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < nLen; i++) nd[i] = Math.random() * 2 - 1;
    this._loadRecordedSamples();
  }

  // Optional real recorded SFX & stone-hall impulse response from /static/audio/manifest.json.
  // Manifest format: { "hallIr": "hall_ir.wav", "parry": ["parry_01.ogg", "parry_02.ogg"], "parry_queen": "queen_parry.ogg", ... }
  _loadRecordedSamples() {
    if (this._samplesPromise) return this._samplesPromise;
    this._samplesPromise = (async () => {
      let manifest;
      try {
        const res = await fetch('/static/audio/manifest.json');
        if (!res.ok) return;
        manifest = await res.json();
      } catch {
        return;
      }
      if (!manifest || typeof manifest !== 'object') return;
      const decode = async (file) => {
        const r = await fetch(`/static/audio/${file}`);
        if (!r.ok) return null;
        return this.ctx.decodeAudioData(await r.arrayBuffer());
      };
      if (typeof manifest.hallIr === 'string' && this.convolver) {
        try {
          const irBuf = await decode(manifest.hallIr);
          if (irBuf) this.convolver.buffer = irBuf;
        } catch (err) {
          console.warn('Hall IR failed to load:', err);
        }
      }
      for (const [key, val] of Object.entries(manifest)) {
        if (key === 'hallIr') continue;
        const files = Array.isArray(val) ? val : (typeof val === 'string' ? [val] : []);
        const buffers = [];
        for (const f of files) {
          try {
            const buf = await decode(f);
            if (buf) buffers.push(buf);
          } catch (err) {
            console.warn(`Audio sample failed (${key}):`, f, err);
          }
        }
        if (buffers.length) this.samples.set(key, buffers);
      }
    })();
    return this._samplesPromise;
  }

  _playSample(keys, at, { gain = 0.75, wet = 0.45, rate = 1, jitter = 0.05 } = {}) {
    for (const k of keys) {
      const list = this.samples.get(k);
      if (!list || !list.length) continue;
      const buf = list[Math.floor(Math.random() * list.length)];
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = Math.max(0.5, rate * (1 + (Math.random() - 0.5) * jitter));
      const g = this.ctx.createGain();
      g.gain.value = gain;
      src.connect(g);
      this._out(g, wet);
      src.start(at);
      return true;
    }
    return false;
  }

  _out(node, wet = 1) {
    node.connect(this.master);
    if (wet > 0) {
      const send = this.ctx.createGain();
      send.gain.value = wet;
      node.connect(send);
      send.connect(this.reverbSend);
    }
  }

  // Filtered noise burst with an attack/decay envelope and an optional filter sweep
  _noise(at, dur, { type = 'bandpass', freq = 1000, freqEnd = null, Q = 1, gain = 0.3, attack = 0.004, wet = 1 } = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = ctx.createBiquadFilter();
    filt.type = type;
    filt.Q.value = Q;
    filt.frequency.setValueAtTime(freq, at);
    if (freqEnd) filt.frequency.exponentialRampToValueAtTime(freqEnd, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(filt);
    filt.connect(g);
    this._out(g, wet);
    src.start(at, Math.random() * 1.5);
    src.stop(at + dur + 0.02);
  }

  // Struck metal: sum of decaying sines at inharmonic ratios, slightly detuned for shimmer
  _ring(at, base, { ratios = [1, 2.76, 5.4, 8.93], decay = 0.6, gain = 0.12, wet = 1 } = {}) {
    const ctx = this.ctx;
    ratios.forEach((r, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const f = base * r * (1 + (Math.random() - 0.5) * 0.012);
      if (f > ctx.sampleRate / 2.2) return;
      osc.frequency.setValueAtTime(f, at);
      const g = ctx.createGain();
      const amp = gain / (1 + i * 0.7);
      const d = decay / (1 + i * 0.9);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(amp, at + 0.0015);
      g.gain.exponentialRampToValueAtTime(0.0001, at + d);
      osc.connect(g);
      this._out(g, wet);
      osc.start(at);
      osc.stop(at + d + 0.02);
    });
  }

  // Pitched body thump (chest/armour hitting, boots on stone)
  _thump(at, from, to, dur, gain) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g);
    this._out(g, 0.4);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  _now() {
    const ctx = this.ensureCtx();
    return ctx ? ctx.currentTime + 0.005 : null;
  }

  playMove(ev = null) {
    const t = this._now();
    if (t === null) return;
    if (ev?.is_castling) {
      // Two weighted marble pieces sliding across stone and locking down in sequence
      this._noise(t, 0.2, { type: 'bandpass', freq: 620, freqEnd: 310, Q: 1.4, gain: 0.14, attack: 0.025, wet: 0.45 });
      this._thump(t + 0.05, 130, 52, 0.11, 0.26);
      this._ring(t + 0.05, 1750, { ratios: [1, 2.35], decay: 0.045, gain: 0.032, wet: 0.35 });
      this._noise(t + 0.16, 0.22, { type: 'bandpass', freq: 480, freqEnd: 240, Q: 1.5, gain: 0.16, attack: 0.025, wet: 0.45 });
      this._thump(t + 0.24, 105, 42, 0.14, 0.32);
      this._ring(t + 0.24, 1420, { ratios: [1, 2.3], decay: 0.05, gain: 0.038, wet: 0.35 });
      return;
    }
    const piece = ev?.attacker_start_type || 'pawn';
    // Every piece uses natural weighted marble-on-stone acoustics differentiated by mass & stride
    switch (piece) {
      case 'pawn':
        // Small weighted pawn set down crisply
        this._thump(t, 210, 105, 0.055, 0.17);
        this._ring(t, 2350 + Math.random() * 200, { ratios: [1, 2.4], decay: 0.036, gain: 0.035, wet: 0.28 });
        this._noise(t, 0.02, { type: 'bandpass', freq: 2100, Q: 1.6, gain: 0.06, attack: 0.001, wet: 0.2 });
        break;
      case 'knight':
        // Sculpted marble leap: soft lift brush, then a two-point weighted landing
        this._noise(t, 0.06, { type: 'bandpass', freq: 950, freqEnd: 520, Q: 1.5, gain: 0.07, attack: 0.01, wet: 0.3 });
        this._thump(t + 0.05, 165, 74, 0.07, 0.23);
        this._ring(t + 0.05, 1850, { ratios: [1, 2.32], decay: 0.04, gain: 0.035, wet: 0.32 });
        this._thump(t + 0.115, 140, 62, 0.075, 0.2);
        this._ring(t + 0.115, 1620, { ratios: [1, 2.28], decay: 0.04, gain: 0.028, wet: 0.32 });
        break;
      case 'bishop':
        // Tall slender stone glide ending with a clean medium-pitch marble click
        this._noise(t, 0.13, { type: 'bandpass', freq: 1150, freqEnd: 620, Q: 1.6, gain: 0.085, attack: 0.02, wet: 0.38 });
        this._thump(t + 0.05, 175, 86, 0.07, 0.19);
        this._ring(t + 0.05, 2050 + Math.random() * 140, { ratios: [1, 2.38], decay: 0.045, gain: 0.036, wet: 0.35 });
        break;
      case 'rook':
        // Heavy flat-based marble block dragged across stone, settling solidly
        this._noise(t, 0.18, { type: 'bandpass', freq: 680, freqEnd: 280, Q: 1.4, gain: 0.17, attack: 0.02, wet: 0.4 });
        this._noise(t, 0.14, { type: 'lowpass', freq: 260, gain: 0.14, attack: 0.02, wet: 0.25 });
        this._thump(t + 0.06, 108, 42, 0.14, 0.34);
        this._ring(t + 0.06, 1380, { ratios: [1, 2.22], decay: 0.05, gain: 0.032, wet: 0.32 });
        break;
      case 'queen':
        // Swift balanced polished-stone slide into a refined crisp base click
        this._noise(t, 0.14, { type: 'bandpass', freq: 1450, freqEnd: 780, Q: 1.4, gain: 0.09, attack: 0.018, wet: 0.42 });
        this._thump(t + 0.05, 152, 72, 0.08, 0.23);
        this._ring(t + 0.05, 1920 + Math.random() * 140, { ratios: [1, 2.34, 3.85], decay: 0.05, gain: 0.04, wet: 0.38 });
        break;
      case 'king':
        // Heaviest piece: unhurried settle with deep marble body resonance
        this._noise(t, 0.12, { type: 'bandpass', freq: 520, freqEnd: 260, Q: 1.5, gain: 0.11, attack: 0.02, wet: 0.42 });
        this._thump(t + 0.04, 118, 46, 0.15, 0.3);
        this._ring(t + 0.04, 1480, { ratios: [1, 2.25], decay: 0.055, gain: 0.035, wet: 0.36 });
        this._thump(t + 0.11, 98, 44, 0.12, 0.14);
        break;
      default:
        this._noise(t, 0.07, { type: 'lowpass', freq: 700, gain: 0.12, wet: 0.3 });
        this._thump(t, 140, 70, 0.08, 0.18);
    }
  }

  _profile(piece = 'pawn', isReveal = false) {
    if (isReveal) {
      return {
        whoosh: [700, 4800, 1.0, 0.18, 0.26],
        parry: [2080, [1, 1.5, 2.0, 2.75, 3.9], 1.1, 0.12],
        hit: [115, 38, 0.28, 0.52, 1100, [1, 1.5, 2.4, 3.5]],
        crack: [1250, 155, 48, 0.26, 0.56],
        shatterPitch: 1.35,
        step: [1100, 0.06, 0.065],
      };
    }
    switch (piece) {
      case 'knight': // Mounted lancer: heavy wind rush, jousting shield ping, deep charge
        return {
          whoosh: [260, 1650, 1.1, 0.26, 0.26],
          parry: [1120, [1, 1.85, 2.6, 3.9], 0.65, 0.11],
          hit: [118, 36, 0.28, 0.56, 520, [1, 2.2, 4.1]],
          crack: [860, 135, 42, 0.28, 0.6],
          shatterPitch: 0.9,
          step: [650, 0.07, 0.14],
        };
      case 'bishop': // War priest: hollow bronze mace clang, resonant sacred toll
        return {
          whoosh: [520, 2350, 2.1, 0.2, 0.2],
          parry: [920, [1, 1.5, 2.0, 2.98, 4.15], 1.05, 0.11],
          hit: [142, 46, 0.26, 0.44, 524, [1, 1.5, 2.0, 3.0]],
          crack: [1180, 165, 52, 0.24, 0.5],
          shatterPitch: 1.15,
          step: [820, 0.06, 0.06],
        };
      case 'rook': // Citadel warden: massive low war-hammer air roar, anvil clang, boulder crunch
        return {
          whoosh: [150, 680, 0.9, 0.32, 0.3],
          parry: [410, [1, 1.62, 2.41, 3.55], 0.85, 0.14],
          hit: [76, 24, 0.42, 0.68, 310, [1, 2.1, 3.7]],
          crack: [540, 92, 28, 0.38, 0.7],
          shatterPitch: 0.68,
          step: [360, 0.09, 0.16],
        };
      case 'queen': // Sword maiden: razor-thin blade zip, singing high steel ring, crisp shards
        return {
          whoosh: [950, 5200, 1.6, 0.14, 0.24],
          parry: [2380, [1, 1.42, 2.02, 2.66, 3.52], 1.25, 0.11],
          hit: [145, 52, 0.2, 0.42, 1380, [1, 2.0, 2.95, 4.2]],
          crack: [1480, 195, 68, 0.2, 0.48],
          shatterPitch: 1.45,
          step: [1350, 0.04, 0.055],
        };
      case 'king': // Monarch: towering broad-blade sweep, heavy royal bell clash, executioner drop
        return {
          whoosh: [195, 1180, 1.0, 0.3, 0.28],
          parry: [610, [1, 1.5, 2.0, 2.76, 4.02], 1.35, 0.14],
          hit: [88, 28, 0.44, 0.66, 392, [1, 2.0, 2.76, 4.1]],
          crack: [700, 105, 32, 0.36, 0.68],
          shatterPitch: 0.78,
          step: [440, 0.08, 0.13],
        };
      default: // Pawn: quick light spear zip, tight wooden-shield boss clank
        return {
          whoosh: [740, 3900, 1.5, 0.11, 0.19],
          parry: [1520, [1, 1.9, 2.8], 0.36, 0.085],
          hit: [175, 66, 0.16, 0.36, 860, [1, 2.4, 4.2]],
          crack: [1120, 210, 74, 0.17, 0.44],
          shatterPitch: 1.2,
          step: [980, 0.045, 0.06],
        };
    }
  }

  playWhoosh(piece = 'pawn', isReveal = false) {
    const t = this._now();
    if (t === null) return;
    const [f0, f1, Q, dur, gain] = this._profile(piece, isReveal).whoosh;
    this._noise(t, dur, { type: 'bandpass', freq: f0, freqEnd: f1, Q, gain, attack: dur * 0.32, wet: 0.3 });
    if (piece === 'rook' || piece === 'king') {
      this._thump(t, f0 * 0.65, f0 * 0.35, dur, 0.16);
    } else if (piece === 'queen' || isReveal) {
      this._ring(t + 0.02, isReveal ? 1560 : 1850, { ratios: [1, 2.1], decay: 0.14, gain: 0.028, wet: 0.5 });
    }
  }

  playParry(piece = 'pawn', isReveal = false) {
    const t = this._now();
    if (t === null) return;
    const [base, ratios, decay, gain] = this._profile(piece, isReveal).parry;
    this._noise(t, 0.028, { type: 'highpass', freq: piece === 'rook' ? 1400 : 3000, gain: 0.34, attack: 0.001, wet: 0.5 });
    this._ring(t, base + (Math.random() - 0.5) * 140, { ratios, decay, gain });
    this._noise(t + 0.004, 0.12, { type: 'bandpass', freq: base * 2.4, Q: 2.8, gain: 0.075, wet: 0.6 });
    if (piece === 'pawn') {
      // Wood shield thud behind the steel boss clank
      this._thump(t, 190, 95, 0.08, 0.28);
    } else if (piece === 'rook' || piece === 'king') {
      this._thump(t, 120, 48, 0.16, 0.32);
    }
  }

  playHit(royal = false, piece = 'pawn', isReveal = false) {
    const t = this._now();
    if (t === null) return;
    const [fFrom, fTo, dur, gain, ringF, ratios] = this._profile(piece, isReveal).hit;
    this._noise(t, 0.03, { type: 'highpass', freq: piece === 'rook' ? 1300 : 2400, gain: 0.38, attack: 0.001, wet: 0.4 });
    this._noise(t, 0.18, { type: 'bandpass', freq: ringF * 1.4, freqEnd: Math.max(180, ringF * 0.45), Q: 0.9, gain: 0.3, attack: 0.002 });
    this._thump(t, royal ? fFrom * 0.85 : fFrom, fTo, royal ? dur * 1.35 : dur, royal ? Math.min(0.75, gain * 1.2) : gain);
    this._ring(t, ringF + (Math.random() - 0.5) * 80, { ratios, decay: royal ? 0.65 : 0.34, gain: 0.085 });
  }

  playFall() {
    const t = this._now();
    if (t === null) return;
    this._thump(t, 85, 36, 0.32, 0.5);
    this._noise(t, 0.3, { type: 'lowpass', freq: 520, gain: 0.3, attack: 0.003 });
    this._noise(t + 0.02, 0.18, { type: 'bandpass', freq: 2600, Q: 1.2, gain: 0.07, wet: 0.5 });
  }

  playClatter() {
    const t = this._now();
    if (t === null) return;
    // Dropped steel bouncing: a few ticks, each quieter and closer together
    let at = t;
    let gap = 0.09;
    for (let i = 0; i < 4; i++) {
      const g = 0.07 * Math.pow(0.62, i);
      this._ring(at, 2300 + Math.random() * 900, { ratios: [1, 2.32, 4.25], decay: 0.18, gain: g });
      this._noise(at, 0.02, { type: 'highpass', freq: 3800, gain: g * 2, attack: 0.001 });
      at += gap;
      gap *= 0.7;
    }
  }

  playCrown() {
    const t = this._now();
    if (t === null) return;
    this._ring(t, 1180, { ratios: [1, 2.4, 3.9, 5.6], decay: 1.3, gain: 0.08 });
    this._ring(t + 0.16, 1180, { ratios: [1, 2.4, 3.9], decay: 0.7, gain: 0.04 });
  }

  playCheck() {
    const t = this._now();
    if (t === null) return;
    if (this._playSample(['check'], t, { gain: 0.8, wet: 0.75 })) return;
    // Low tolling bell: menace without a game-show beep
    this._ring(t, 196, { ratios: [1, 2.0, 2.4, 3.0, 4.2], decay: 1.6, gain: 0.14 });
  }

  playReveal() {
    const t = this._now();
    if (t === null) return;
    if (this._playSample(['reveal'], t, { gain: 0.85, wet: 0.8 })) return;
    this._noise(t, 0.45, { type: 'bandpass', freq: 600, freqEnd: 4200, Q: 0.8, gain: 0.12, attack: 0.25, wet: 0.8 });
    this._ring(t + 0.22, 880, { ratios: [1, 2.0, 3.01, 4.17], decay: 1.4, gain: 0.07 });
    this._thump(t + 0.22, 120, 50, 0.3, 0.3);
  }

  playStep(piece = 'pawn', isReveal = false) {
    const t = this._now();
    if (t === null) return;
    const [freq, dur, gain] = this._profile(piece, isReveal).step;
    this._noise(t, dur, { type: 'lowpass', freq, gain, wet: 0.22 });
    if (piece === 'rook' || piece === 'king') this._thump(t, 95, 42, 0.08, gain * 0.9);
  }

  // Shield boss slamming into armour: wood-and-iron thud, a short dull clank
  playBash() {
    const t = this._now();
    if (t === null) return;
    this._thump(t, 170, 75, 0.14, 0.45);
    this._noise(t, 0.1, { type: 'lowpass', freq: 1400, gain: 0.3, attack: 0.002 });
    this._ring(t, 430, { ratios: [1, 2.3, 3.9], decay: 0.14, gain: 0.06 });
  }

  playHoof() {
    const t = this._now();
    if (t === null) return;
    this._thump(t, 120, 55, 0.07, 0.22 + Math.random() * 0.08);
    this._noise(t, 0.05, { type: 'bandpass', freq: 700, Q: 1.2, gain: 0.1, wet: 0.2 });
  }

  // Lance shaft exploding: a sharp crack followed by a burst of small splintering snaps
  playSplinter() {
    const t = this._now();
    if (t === null) return;
    this._noise(t, 0.05, { type: 'highpass', freq: 1800, gain: 0.5, attack: 0.001 });
    this._ring(t, 330, { ratios: [1, 2.9, 5.1], decay: 0.09, gain: 0.08 });
    for (let i = 0; i < 6; i++) {
      const at = t + 0.02 + Math.random() * 0.16;
      this._noise(at, 0.018, { type: 'bandpass', freq: 2200 + Math.random() * 2500, Q: 2, gain: 0.12 * Math.random() + 0.04 });
    }
  }

  // Halberd into flagstone: sub boom, rock crunch, and grit raining down
  playQuake() {
    const t = this._now();
    if (t === null) return;
    this._thump(t, 70, 26, 0.7, 0.7);
    this._noise(t, 0.5, { type: 'lowpass', freq: 320, gain: 0.45, attack: 0.004 });
    this._noise(t, 0.12, { type: 'bandpass', freq: 950, Q: 0.8, gain: 0.3, attack: 0.002 });
    for (let i = 0; i < 5; i++) {
      this._noise(t + 0.12 + Math.random() * 0.35, 0.025, { type: 'bandpass', freq: 3000 + Math.random() * 2000, Q: 3, gain: 0.05 });
    }
  }

  // Sacred strike: a thunderclap crack that blooms into a resonant, bell-like chord
  playSmite() {
    const t = this._now();
    if (t === null) return;
    this._noise(t, 0.04, { type: 'highpass', freq: 2500, gain: 0.35, attack: 0.001, wet: 0.8 });
    this._noise(t, 0.6, { type: 'bandpass', freq: 3200, freqEnd: 500, Q: 0.7, gain: 0.14, attack: 0.01, wet: 1 });
    this._ring(t, 262, { ratios: [1, 1.5, 2.0, 3.0, 4.0], decay: 2.0, gain: 0.09 });
    this._thump(t, 140, 45, 0.4, 0.4);
  }

  // The King's executioner blow: the deepest hit of all, with a long armour rattle
  playExecute() {
    const t = this._now();
    if (t === null) return;
    this._thump(t, 90, 30, 0.6, 0.6);
    this._noise(t, 0.35, { type: 'lowpass', freq: 600, gain: 0.35, attack: 0.003 });
    this._ring(t + 0.03, 520, { ratios: [1, 2.76, 5.4], decay: 0.5, gain: 0.06 });
  }

  // ---- Marble battles: stone striking stone, fracturing and raining onto the board ----

  // Polished marble base set down on the board: a bright click over a small body
  playTap() {
    const t = this._now();
    if (t === null) return;
    this._ring(t, 2500 + Math.random() * 600, { ratios: [1, 2.41, 4.1], decay: 0.05, gain: 0.05, wet: 0.3 });
    this._thump(t, 260, 120, 0.05, 0.14);
    this._noise(t, 0.02, { type: 'highpass', freq: 3000, gain: 0.08, attack: 0.001, wet: 0.2 });
  }

  // A heavy piece landing after a bound or a throw
  playLand() {
    const t = this._now();
    if (t === null) return;
    this._thump(t, 150, 48, 0.2, 0.5);
    this._noise(t, 0.12, { type: 'lowpass', freq: 900, gain: 0.26, attack: 0.002, wet: 0.4 });
    this._ring(t, 1900 + Math.random() * 400, { ratios: [1, 2.3, 3.7], decay: 0.07, gain: 0.05 });
  }

  // Stone dragged across stone: a gritty scrape that drops in pitch as it brakes
  playSlide() {
    const t = this._now();
    if (t === null) return;
    this._noise(t, 0.38, { type: 'bandpass', freq: 1300, freqEnd: 380, Q: 1.6, gain: 0.16, attack: 0.03, wet: 0.3 });
    this._noise(t, 0.3, { type: 'lowpass', freq: 260, gain: 0.18, attack: 0.03, wet: 0.2 });
  }

  // Marble knocking marble: hard, short and glassy, with a chip of grit
  playKnock() {
    const t = this._now();
    if (t === null) return;
    this._noise(t, 0.018, { type: 'highpass', freq: 2600, gain: 0.5, attack: 0.001, wet: 0.5 });
    this._ring(t, 1500 + Math.random() * 300, { ratios: [1, 2.17, 3.62, 5.1], decay: 0.12, gain: 0.09 });
    this._thump(t, 210, 85, 0.1, 0.4);
    for (let i = 0; i < 3; i++) {
      this._noise(t + 0.03 + Math.random() * 0.1, 0.015, { type: 'bandpass', freq: 3500 + Math.random() * 2500, Q: 3, gain: 0.05 });
    }
  }

  // The blow that breaks it: a sharp report and the deep crunch of the stone giving way
  playCrack(piece = 'pawn', isReveal = false) {
    const t = this._now();
    if (t === null) return;
    const [ringF, f0, f1, dur, gain] = this._profile(piece, isReveal).crack;
    this._noise(t, 0.028, { type: 'highpass', freq: piece === 'rook' ? 1200 : 2000, gain: 0.58, attack: 0.001, wet: 0.7 });
    this._noise(t + 0.004, 0.13, { type: 'bandpass', freq: ringF * 2.1, freqEnd: Math.max(220, ringF * 0.65), Q: 1.1, gain: 0.32, attack: 0.002 });
    this._ring(t, ringF + (Math.random() - 0.5) * 140, { ratios: [1, 2.6, 4.4], decay: 0.12, gain: 0.075 });
    this._thump(t, f0, f1, dur, gain);
  }

  // Stone bursting apart, then the fragments rain down and skitter across the board,
  // dense at first and thinning out (like a real cascade)
  playShatter(royal = false, piece = 'pawn', isReveal = false) {
    const t = this._now();
    if (t === null) return;
    const sp = this._profile(piece, isReveal).shatterPitch;
    this._thump(t, (royal ? 95 : 120) * (0.7 + 0.3 * sp), 30, royal ? 0.8 : 0.5, royal ? 0.75 : 0.55);
    this._noise(t, royal ? 0.7 : 0.45, { type: 'lowpass', freq: 520 * sp, gain: royal ? 0.45 : 0.34, attack: 0.003 });
    this._noise(t, 0.2, { type: 'bandpass', freq: 1800 * sp, freqEnd: 600 * sp, Q: 0.8, gain: 0.25, attack: 0.002, wet: 0.6 });
    const count = royal ? 30 : 20;
    for (let i = 0; i < count; i++) {
      const k = i / count;
      const at = t + 0.05 + Math.pow(k, 1.7) * (royal ? 1.0 : 0.75) + Math.random() * 0.03;
      const g = (0.06 + Math.random() * 0.06) * (1 - 0.7 * k);
      this._noise(at, 0.014 + Math.random() * 0.02, { type: 'bandpass', freq: (1800 + Math.random() * 4800) * sp, Q: 2.5, gain: g, attack: 0.001, wet: 0.5 });
      if (Math.random() < 0.45) {
        this._ring(at, (2200 + Math.random() * 2600) * sp, { ratios: [1, 2.3, 3.9], decay: 0.04 + Math.random() * 0.05, gain: g * 0.55, wet: 0.4 });
      }
    }
  }

  // A big fragment hitting the board
  playRubble() {
    const t = this._now();
    if (t === null) return;
    this._thump(t, 190 + Math.random() * 60, 80, 0.06, 0.12 + Math.random() * 0.06);
    this._ring(t, 2000 + Math.random() * 1800, { ratios: [1, 2.5, 4.2], decay: 0.05, gain: 0.04, wet: 0.3 });
  }

  // A toppling king grinding over the edge of its base
  playTip() {
    const t = this._now();
    if (t === null) return;
    this._noise(t, 0.55, { type: 'bandpass', freq: 420, freqEnd: 900, Q: 2.2, gain: 0.16, attack: 0.08, wet: 0.5 });
    this._thump(t, 70, 40, 0.5, 0.25);
  }

  // Duel stages: layer real recorded stone/steel/plate transients with physical synthesis
  // so clashes have crisp metallic attack AND natural ringing resonance inside the castle hall.
  playStage(stage, piece = 'pawn', isReveal = false) {
    const t = this._now();
    if (t !== null) {
      const rateByPiece = { pawn: 1.12, queen: 1.08, bishop: 1.0, knight: 0.94, king: 0.84, rook: 0.76 };
      const rate = rateByPiece[piece] || 1.0;
      const keys = isReveal ? [`${stage}_reveal`, `${stage}_${piece}`, stage] : [`${stage}_${piece}`, stage];
      const layerGain = stage === 'step' ? 0.34 : stage === 'whoosh' ? 0.26 : stage === 'parry' ? 0.42 : 0.48;
      this._playSample(keys, t, { gain: layerGain, wet: stage === 'crack' || stage === 'rubble' ? 0.6 : 0.45, rate });
    }
    switch (stage) {
      case 'step': this.playStep(piece, isReveal); break;
      case 'hoof': this.playHoof(); break;
      case 'bash': this.playBash(); break;
      case 'splinter': this.playSplinter(); break;
      case 'quake': this.playQuake(); break;
      case 'smite': this.playSmite(); break;
      case 'execute': this.playExecute(); break;
      case 'whoosh': this.playWhoosh(piece, isReveal); break;
      case 'parry': this.playParry(piece, isReveal); break;
      case 'hit': this.playHit(false, piece, isReveal); break;
      case 'royal-hit': this.playHit(true, piece, isReveal); break;
      case 'fall': this.playFall(); break;
      case 'clatter': this.playClatter(); break;
      case 'crown': this.playCrown(); break;
      case 'tap': this.playTap(); break;
      case 'land': this.playLand(); break;
      case 'slide': this.playSlide(); break;
      case 'knock': this.playKnock(); break;
      case 'crack': this.playCrack(piece, isReveal); break;
      case 'shatter': this.playShatter(false, piece, isReveal); break;
      case 'royal-shatter': this.playShatter(true, piece, isReveal); break;
      case 'rubble': this.playRubble(); break;
      case 'tip': this.playTip(); break;
      default: break;
    }
  }
}

const THEMES = [
  { id: 'battleground', className: 'theme-battleground', label: 'Board: Marble' },
  { id: 'ocean', className: 'theme-ocean', label: 'Board: Lapis' },
  { id: 'wood', className: 'theme-wood', label: 'Board: Rosso' },
  { id: 'forest', className: 'theme-forest', label: 'Board: Verde' },
];

const PIECE_THEMES = [
  { id: 'royal', label: 'Pieces: Royal' },
  { id: 'empire', label: 'Pieces: Empire' },
  { id: 'jade', label: 'Pieces: Jade' },
  { id: 'frost', label: 'Pieces: Frost' },
];

function sqToAlg(r, c) {
  return `${String.fromCharCode(97 + c)}${8 - r}`;
}

class HiddenQueen3DApp {
  constructor() {
    this.audio = new CombatAudio();
    this.sessionId = localStorage.getItem('hq_chess_session') || '';
    this.sessionToken = localStorage.getItem('hq_chess_token') || '';
    this.game = null;
    this.flipped = false;
    this.themeIdx = 0;
    this.pieceThemeIdx = 0;
    this.cameraPreset = 'battle';
    this.selectedSq = null;
    this.pendingPromoMoves = [];
    this.isBusy = false;
    this.viewPly = null;
    this.lastLiveBanner = null;

    this.whiteClock = 600;
    this.blackClock = 600;
    this.clockInterval = null;

    this.bindDOM();
    this.arena = new Arena3D(this.els.arena3d, this.els.calloutLayer, {
      onSquareClick: (r, c) => this.handleSquareTap(r, c),
      onSquareHover: (sq) => this.handleSquareHover(sq),
      canDragSquare: (r, c) => this.canDragFrom(r, c),
      onDragStart: (r, c) => this.handleDragStart(r, c),
      onDragDrop: (fromSq, toSq) => this.handleDragDrop(fromSq, toSq),
    });
    this.initMiniBoardDrag();

    this.startNewGame();
  }

  bindDOM() {
    const $ = (id) => document.getElementById(id);
    this.els = {
      arena3d: $('arena3d'),
      calloutLayer: $('calloutLayer'),
      statusBanner: $('statusBanner'),
      topHud: $('topHud'),
      bottomHud: $('bottomHud'),
      topHudMobile: $('topHudMobile'),
      bottomHudMobile: $('bottomHudMobile'),
      topPlayerName: $('topPlayerName'),
      bottomPlayerName: $('bottomPlayerName'),
      topPlayerNameMobile: $('topPlayerNameMobile'),
      bottomPlayerNameMobile: $('bottomPlayerNameMobile'),
      topClock: $('topClock'),
      bottomClock: $('bottomClock'),
      topClockMobile: $('topClockMobile'),
      bottomClockMobile: $('bottomClockMobile'),
      miniBoardDesktop: $('miniBoardDesktop'),
      miniBoardMobile: $('miniBoardMobile'),
      topThinking: $('topThinking'),
      engineBadgeDesktop: $('engineBadgeDesktop'),
      engineBadgeMobile: $('engineBadgeMobile'),
      moveLogList: $('moveLogList'),
      moveCountBadge: $('moveCountBadge'),
      promotionModal: $('promotionModal'),
      drawOfferModal: $('drawOfferModal'),
      drawOfferTitle: $('drawOfferTitle'),
      drawOfferSub: $('drawOfferSub'),
      gameOverModal: $('gameOverModal'),
      gameOverTitle: $('gameOverTitle'),
      commandPanel: $('commandPanel'),
      btnMode: $('btnMode'),
      btnDifficulty: $('btnDifficulty'),
      btnTheme: $('btnTheme'),
      btnPieceTheme: $('btnPieceTheme'),
      btnCameraDesktop: $('btnCameraDesktop'),
      btnCameraMobile: $('btnCameraMobile'),
      btnOfferDraw: $('btnOfferDraw'),
      btnResign: $('btnResign'),
      btnSoundDesktop: $('btnSoundDesktop'),
      btnSoundMobile: $('btnSoundMobile'),
      btnPrevMove: $('btnPrevMove'),
      btnNextMove: $('btnNextMove'),
      btnLiveMove: $('btnLiveMove'),
      btnPrevMoveMobile: $('btnPrevMoveMobile'),
      btnNextMoveMobile: $('btnNextMoveMobile'),
      btnToggleDrawer: $('btnToggleDrawer'),
      hqPromptCard: $('hqPromptCard'),
      hqPromptTitle: $('hqPromptTitle'),
      hqPromptSub: $('hqPromptSub'),
      btnPromptAutoHq: $('btnPromptAutoHq'),
    };

    this.els.movesPanel = $('movesPanel');
    this.els.btnToggleMoves = $('btnToggleMoves');
    if (window.innerWidth <= 960) {
      this.els.commandPanel.classList.add('collapsed-mobile');
      if (this.els.movesPanel) this.els.movesPanel.classList.add('collapsed-mobile');
    }

    $('btnNewDesktop').onclick = () => this.startNewGame();
    $('btnNewMobile').onclick = () => this.startNewGame();
    $('btnPlayAgain').onclick = () => this.startNewGame();
    $('btnUndoDesktop').onclick = () => this.undoMove();
    $('btnUndoMobile').onclick = () => this.undoMove();
    $('btnAutoHqDesktop').onclick = () => this.autoPickHQ();
    $('btnAutoHqMobile').onclick = () => this.autoPickHQ();
    if (this.els.btnPromptAutoHq) this.els.btnPromptAutoHq.onclick = () => this.autoPickHQ();
    $('btnFlipDesktop').onclick = () => this.toggleFlip();
    $('btnFlipMobile').onclick = () => this.toggleFlip();

    this.els.btnMode.onclick = () => this.toggleMode();
    this.els.btnDifficulty.onclick = () => this.cycleDifficulty();
    this.els.btnTheme.onclick = () => this.cycleTheme();
    this.els.btnPieceTheme.onclick = () => this.cyclePieceTheme();
    this.els.btnCameraDesktop.onclick = () => this.toggleCamera();
    this.els.btnCameraMobile.onclick = () => this.toggleCamera();
    this.els.btnOfferDraw.onclick = () => this.offerDraw();
    this.els.btnResign.onclick = () => this.resignGame();
    $('btnAcceptDraw').onclick = () => this.respondDraw('accept');
    $('btnDeclineDraw').onclick = () => this.respondDraw('decline');
    this.els.btnSoundDesktop.onclick = () => this.toggleSound();
    this.els.btnSoundMobile.onclick = () => this.toggleSound();

    if (this.els.btnPrevMove) this.els.btnPrevMove.onclick = () => this.stepHistory(-1);
    if (this.els.btnNextMove) this.els.btnNextMove.onclick = () => this.stepHistory(1);
    if (this.els.btnLiveMove) this.els.btnLiveMove.onclick = () => this.jumpToLive();
    if (this.els.btnPrevMoveMobile) this.els.btnPrevMoveMobile.onclick = () => this.stepHistory(-1);
    if (this.els.btnNextMoveMobile) this.els.btnNextMoveMobile.onclick = () => this.stepHistory(1);

    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.stepHistory(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.stepHistory(1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        this.jumpToPly(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        this.jumpToLive();
      }
    });

    this.initPanelToggles();

    document.querySelectorAll('.promo-choice').forEach((btn) => {
      btn.onclick = () => {
        const choice = btn.dataset.promo;
        this.els.promotionModal.classList.add('hidden');
        const move = this.pendingPromoMoves.find((m) => m.promotion_choice === choice);
        this.pendingPromoMoves = [];
        if (move) this.submitMove(move.from_sq, move.to_sq, choice);
      };
    });
  }

  initPanelToggles() {
    const panels = [
      { panel: this.els.commandPanel, btn: this.els.btnToggleDrawer },
      { panel: this.els.movesPanel, btn: this.els.btnToggleMoves },
    ].filter((p) => p.panel && p.btn);
    // Phones show panels as drawers that share one slot, so opening one closes the other
    const drawerQuery = window.matchMedia('(max-width: 760px), (max-height: 500px) and (orientation: landscape)');
    const sync = () => {
      for (const { panel, btn } of panels) {
        const open = !panel.classList.contains('collapsed-mobile');
        btn.setAttribute('aria-expanded', String(open));
        btn.classList.toggle('is-active', open);
      }
    };
    const setOpen = (panel, open) => {
      if (open && drawerQuery.matches) {
        for (const other of panels) if (other.panel !== panel) other.panel.classList.add('collapsed-mobile');
      }
      panel.classList.toggle('collapsed-mobile', !open);
      sync();
    };

    for (const { panel, btn } of panels) {
      btn.onclick = () => setOpen(panel, panel.classList.contains('collapsed-mobile'));
    }
    document.querySelectorAll('[data-close-panel]').forEach((closeBtn) => {
      const panel = document.getElementById(closeBtn.dataset.closePanel);
      if (panel) closeBtn.onclick = () => setOpen(panel, false);
    });
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !drawerQuery.matches) return;
      for (const { panel } of panels) panel.classList.add('collapsed-mobile');
      sync();
    });
    sync();
  }

  async api(path, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.sessionToken) {
      headers['X-Session-Token'] = this.sessionToken;
    }
    const res = await fetch(path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || `Request failed (${res.status})`);
    }
    const data = await res.json();
    if (data?.session_token) {
      this.sessionToken = data.session_token;
      localStorage.setItem('hq_chess_token', this.sessionToken);
    }
    return data;
  }

  startClockTicker() {
    if (this.clockInterval) clearInterval(this.clockInterval);
    this.clockInterval = setInterval(() => {
      if (!this.game || this.game.state !== 'PLAYING' || this.isBusy) return;
      if (this.game.turn === 'white') this.whiteClock = Math.max(0, this.whiteClock - 1);
      else this.blackClock = Math.max(0, this.blackClock - 1);
      this.renderClocks();
    }, 1000);
  }

  formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  async startNewGame() {
    if (this.isBusy) return;
    this.selectedSq = null;
    this.pendingPromoMoves = [];
    this.els.promotionModal.classList.add('hidden');
    this.els.drawOfferModal.classList.add('hidden');
    this.els.gameOverModal.classList.add('hidden');

    const data = await this.api('/api/game/new', {
      session_id: this.sessionId || null,
      mode: this.game ? this.game.game_mode : 'ai',
      difficulty: this.game ? this.game.difficulty : 'medium',
    });
    this.sessionId = data.session_id;
    localStorage.setItem('hq_chess_session', this.sessionId);
    this.whiteClock = 600;
    this.blackClock = 600;
    this.startClockTicker();
    this.arena.clearAnimations();
    this.applyState(data);
  }

  async selectHQ(r, c) {
    if (this.isBusy) return;
    this.audio.playReveal();
    const data = await this.api('/api/game/select-hq', {
      session_id: this.sessionId,
      square: [r, c],
    });
    this.applyState(data);
  }

  async autoPickHQ() {
    if (!this.game || !this.game.state.startsWith('SELECT_') || this.isBusy) return;
    this.audio.playReveal();
    const data = await this.api('/api/game/select-hq', {
      session_id: this.sessionId,
      auto: true,
    });
    this.applyState(data);
  }

  async submitMove(fromSq, toSq, promotionChoice = null) {
    if (this.isBusy) return;
    this.isBusy = true;
    this.selectedSq = null;
    this.renderHistoryNav();
    try {
      const data = await this.api('/api/game/move', {
        session_id: this.sessionId,
        from_sq: fromSq,
        to_sq: toSq,
        promotion_choice: promotionChoice,
      });
      // Let the engine think while the player's move plays out, so the reply follows without a pause
      const aiTurn = data.state === 'PLAYING' && data.game_mode === 'ai' && data.turn === 'black';
      const aiReply = aiTurn ? this.api('/api/game/ai-move', { session_id: this.sessionId }) : null;
      if (aiReply) aiReply.catch(() => {});
      await this.presentMoveTransition(data);

      if (aiReply) {
        await this.triggerAIMove(aiReply);
      }
    } finally {
      this.isBusy = false;
      this.renderClocks();
      this.renderHistoryNav();
    }
  }

  async triggerAIMove(pending = null) {
    this.els.topThinking.classList.remove('hidden');
    try {
      const data = await (pending || this.api('/api/game/ai-move', { session_id: this.sessionId }));
      this.els.topThinking.classList.add('hidden');
      await this.presentMoveTransition(data);
    } catch (e) {
      this.els.topThinking.classList.add('hidden');
      console.error(e);
    }
  }

  presentMoveTransition(data) {
    return new Promise((resolve) => {
      const ev = data.last_move_event;
      if (!ev) {
        this.applyState(data);
        resolve();
        return;
      }

      this.audio.playMove(ev);
      this.viewPly = null;
      this.game = data;
      this.arena.syncHighlights(data, null);
      this.renderMiniBoards();
      this.renderHUD();
      this.renderMoveLog();
      this.renderHistoryNav();

      this.arena.startMoveAnimation(
        ev,
        data.grid,
        (stage, piece, isReveal) => this.audio.playStage(stage, piece, isReveal),
        () => {
          if (ev.reveals_hidden_queen) this.audio.playReveal();
          if (ev.is_check) this.audio.playCheck();
          this.applyState(data);
          resolve();
        }
      );
    });
  }

  async undoMove() {
    if (!this.game || this.isBusy || (this.game.state !== 'PLAYING' && this.game.state !== 'GAME_OVER')) return;
    this.selectedSq = null;
    this.els.gameOverModal.classList.add('hidden');
    const data = await this.api('/api/game/undo', { session_id: this.sessionId });
    this.arena.clearAnimations();
    this.applyState(data);
  }

  async toggleMode() {
    if (!this.game || this.isBusy) return;
    const nextMode = this.game.game_mode === 'ai' ? 'pvp' : 'ai';
    this.selectedSq = null;
    const data = await this.api('/api/game/settings', {
      session_id: this.sessionId,
      mode: nextMode,
    });
    this.whiteClock = 600;
    this.blackClock = 600;
    this.arena.clearAnimations();
    this.applyState(data);
  }

  async cycleDifficulty() {
    if (!this.game || this.isBusy) return;
    const order = ['easy', 'medium', 'hard'];
    const next = order[(order.indexOf(this.game.difficulty) + 1) % order.length];
    const data = await this.api('/api/game/settings', {
      session_id: this.sessionId,
      difficulty: next,
    });
    this.applyState(data);
  }

  toggleFlip() {
    this.flipped = !this.flipped;
    this.arena.setFlipped(this.flipped);
    this.renderMiniBoards();
    this.renderHUD();
    this.renderClocks();
    this.renderHqPrompt();
  }

  cycleTheme() {
    this.themeIdx = (this.themeIdx + 1) % THEMES.length;
    const theme = THEMES[this.themeIdx];
    document.body.className = theme.className;
    this.els.btnTheme.textContent = theme.label;
    this.arena.setTheme(theme.id);
  }

  cyclePieceTheme() {
    this.pieceThemeIdx = (this.pieceThemeIdx + 1) % PIECE_THEMES.length;
    const pt = PIECE_THEMES[this.pieceThemeIdx];
    this.els.btnPieceTheme.textContent = pt.label;
    this.arena.setPieceTheme(pt.id, this.game ? this.game.grid : null);
    this.renderMiniBoards();
  }

  async resignGame() {
    if (!this.game || this.isBusy || this.game.state === 'GAME_OVER') return;
    this.els.drawOfferModal.classList.add('hidden');
    const data = await this.api('/api/game/resign', { session_id: this.sessionId });
    this.applyState(data);
  }

  async offerDraw() {
    if (!this.game || this.isBusy || this.game.state !== 'PLAYING') return;
    const data = await this.api('/api/game/offer-draw', { session_id: this.sessionId });
    if (data.draw_pending) {
      const proposer = data.draw_offered_by === 'white' ? 'White' : 'Black';
      const responder = data.draw_offered_by === 'white' ? 'Black' : 'White';
      this.els.drawOfferTitle.textContent = `${proposer} Offers a Draw`;
      this.els.drawOfferSub.textContent = `${responder}, do you accept the draw?`;
      this.els.drawOfferModal.classList.remove('hidden');
      if (data.banner) {
        this.els.statusBanner.textContent = data.banner.text;
        this.els.statusBanner.className = `status-banner tone-${data.banner.tone || 'gold'}`;
      }
      return;
    }
    this.applyState(data);
  }

  async respondDraw(decision) {
    this.els.drawOfferModal.classList.add('hidden');
    if (!this.game || this.isBusy) return;
    const data = await this.api('/api/game/offer-draw', {
      session_id: this.sessionId,
      decision,
    });
    this.applyState(data);
  }

  toggleCamera() {
    this.cameraPreset = this.cameraPreset === 'battle' ? 'top' : 'battle';
    this.arena.applyCameraPreset(this.cameraPreset, false);
    this.els.btnCameraDesktop.textContent = this.cameraPreset === 'battle' ? 'Cam: 3D Battle' : 'Cam: Top-Down';
    this.els.btnCameraMobile.textContent = this.cameraPreset === 'battle' ? 'Cam: 3D' : 'Cam: Top';
  }

  toggleSound() {
    this.audio.enabled = !this.audio.enabled;
    const icon = this.audio.enabled ? '&#128266;' : '&#128263;';
    this.els.btnSoundDesktop.innerHTML = icon;
    this.els.btnSoundMobile.innerHTML = icon;
  }

  getDisplayState() {
    if (!this.game) return null;
    const tl = this.game.timeline || [];
    const maxPly = Math.max(0, tl.length - 1);
    if (this.viewPly === null || this.viewPly >= maxPly || tl.length === 0) {
      return {
        ...this.game,
        _viewPly: maxPly,
        _maxPly: maxPly,
        _isReviewing: false,
      };
    }
    const snap = tl[Math.max(0, Math.min(maxPly, this.viewPly))];
    return {
      ...this.game,
      grid: snap.grid,
      last_move_squares: snap.last_move_squares,
      king_in_check_sq: snap.king_in_check_sq,
      turn: snap.turn,
      _viewPly: this.viewPly,
      _maxPly: maxPly,
      _isReviewing: true,
    };
  }

  stepHistory(delta) {
    if (!this.game || this.isBusy) return;
    const tl = this.game.timeline || [];
    if (tl.length <= 1) return;
    const maxPly = tl.length - 1;
    const curPly = this.viewPly === null ? maxPly : this.viewPly;
    const nextPly = Math.max(0, Math.min(maxPly, curPly + delta));
    if (nextPly === curPly) return;
    this.jumpToPly(nextPly);
  }

  jumpToLive() {
    if (!this.game || this.isBusy) return;
    const tl = this.game.timeline || [];
    if (tl.length === 0) return;
    this.jumpToPly(tl.length - 1);
  }

  jumpToPly(ply) {
    if (!this.game || this.isBusy) return;
    const tl = this.game.timeline || [];
    if (tl.length === 0) return;
    const maxPly = tl.length - 1;
    const clamped = Math.max(0, Math.min(maxPly, ply));
    this.viewPly = clamped >= maxPly ? null : clamped;
    this.selectedSq = null;

    const disp = this.getDisplayState();
    this.audio.playMove();
    this.arena.clearAnimations();
    this.arena.syncBoardPieces(disp.grid);
    this.arena.syncHighlights(disp, null);
    this.renderMiniBoards();
    this.renderMoveLog();
    this.renderHistoryNav();

    if (disp._isReviewing) {
      this.els.gameOverModal.classList.add('hidden');
      const snap = tl[clamped];
      const moveLabel = snap?.san ? `Move ${clamped}: ${snap.san}` : `Start Position`;
      this.els.statusBanner.textContent = `Reviewing ${moveLabel} (${clamped}/${maxPly}) — press ▶ or Live`;
      this.els.statusBanner.className = 'status-banner tone-blue';
    } else {
      if (this.lastLiveBanner) {
        this.els.statusBanner.textContent = this.lastLiveBanner.text;
        this.els.statusBanner.className = `status-banner tone-${this.lastLiveBanner.tone || 'gold'}`;
      }
      if (this.game.state === 'GAME_OVER') {
        this.els.gameOverTitle.textContent = this.game.game_over_reason || 'Game Over';
        this.els.gameOverModal.classList.remove('hidden');
      }
    }
  }

  renderHistoryNav() {
    if (!this.game) return;
    const tl = this.game.timeline || [];
    const maxPly = Math.max(0, tl.length - 1);
    const curPly = this.viewPly === null ? maxPly : this.viewPly;
    const canPrev = !this.isBusy && maxPly > 0 && curPly > 0;
    const canNext = !this.isBusy && maxPly > 0 && curPly < maxPly;
    const isReviewing = curPly < maxPly;

    if (this.els.btnPrevMove) this.els.btnPrevMove.disabled = !canPrev;
    if (this.els.btnNextMove) this.els.btnNextMove.disabled = !canNext;
    if (this.els.btnPrevMoveMobile) this.els.btnPrevMoveMobile.disabled = !canPrev;
    if (this.els.btnNextMoveMobile) this.els.btnNextMoveMobile.disabled = !canNext;
    if (this.els.btnLiveMove) this.els.btnLiveMove.classList.toggle('hidden', !isReviewing);
  }

  renderHqPrompt() {
    const card = this.els.hqPromptCard;
    if (!card || !this.game) return;
    const isWhitePick = this.game.state === 'SELECT_WHITE_HQ';
    const isBlackPick = this.game.state === 'SELECT_BLACK_HQ';
    if ((!isWhitePick && !isBlackPick) || this.viewPly !== null) {
      card.classList.add('hidden');
      return;
    }

    card.classList.remove('hidden');
    // Always keep the prompt card on the side opposite the highlighted pawn rank
    const pawnsAtBottom = isWhitePick ? !this.flipped : this.flipped;
    card.classList.toggle('bottom-anchor', !pawnsAtBottom);

    if (isWhitePick) {
      this.els.hqPromptTitle.textContent = 'Crown Your White Hidden Queen';
      this.els.hqPromptSub.textContent = 'Tap any glowing gold White pawn on Rank 2 to disguise it as your Queen.';
    } else {
      this.els.hqPromptTitle.textContent = 'Crown Your Black Hidden Queen';
      this.els.hqPromptSub.textContent = 'Player 2: Tap any glowing gold Black pawn on Rank 7 to disguise it as your Queen.';
    }
  }

  applyState(data) {
    this.viewPly = null;
    this.game = data;
    if (data.banner) this.lastLiveBanner = data.banner;
    this.arena.syncBoardPieces(data.grid);
    this.arena.syncHighlights(data, this.selectedSq);
    this.renderMiniBoards();
    this.renderHUD();
    this.renderClocks();
    this.renderMoveLog();
    this.renderHistoryNav();
    this.renderHqPrompt();

    if (data.banner) {
      this.els.statusBanner.textContent = data.banner.text;
      this.els.statusBanner.className = `status-banner tone-${data.banner.tone || 'gold'}`;
    } else if (data.state === 'PLAYING') {
      this.lastLiveBanner = null;
      this.els.statusBanner.textContent = '';
      this.els.statusBanner.className = 'status-banner hidden';
    }

    if (data.state === 'GAME_OVER') {
      this.els.gameOverTitle.textContent = data.game_over_reason || 'Game Over';
      this.els.gameOverModal.classList.remove('hidden');
    } else {
      this.els.gameOverModal.classList.add('hidden');
    }
  }

  handleSquareHover(sq) {
    this.arena.setCandidateHover(sq);
  }

  canDragFrom(r, c) {
    if (!this.game || this.isBusy) return false;
    const disp = this.getDisplayState();
    if (!disp || disp._isReviewing || this.game.state !== 'PLAYING') return false;
    if (this.game.game_mode === 'ai' && this.game.turn !== 'white') return false;
    const p = this.game.grid[r]?.[c];
    if (!p || p.color !== this.game.turn) return false;
    return this.game.legal_moves.some((m) => m.from_sq[0] === r && m.from_sq[1] === c);
  }

  handleDragStart(r, c) {
    if (!this.canDragFrom(r, c)) return;
    this.selectedSq = [r, c];
    this.arena.syncHighlights(this.game, this.selectedSq);
    this.renderMiniBoards();
  }

  handleDragDrop(fromSq, toSq) {
    if (!fromSq || !toSq || !this.game || this.isBusy) return false;
    const disp = this.getDisplayState();
    if (!disp || disp._isReviewing || this.game.state !== 'PLAYING') return false;

    const matches = this.game.legal_moves.filter(
      (m) =>
        m.from_sq[0] === fromSq.row &&
        m.from_sq[1] === fromSq.col &&
        m.to_sq[0] === toSq.row &&
        m.to_sq[1] === toSq.col
    );
    if (matches.length === 0) {
      if (fromSq.row === toSq.row && fromSq.col === toSq.col) {
        this.selectedSq = [fromSq.row, fromSq.col];
      } else {
        this.selectedSq = null;
      }
      this.arena.syncHighlights(this.game, this.selectedSq);
      this.renderMiniBoards();
      return false;
    }

    if (matches.length > 1 && matches.some((m) => m.promotion_choice)) {
      this.openPromotionModal(matches);
    } else {
      this.submitMove([fromSq.row, fromSq.col], [toSq.row, toSq.col], matches[0].promotion_choice || null);
    }
    return true;
  }

  initMiniBoardDrag() {
    this.miniDrag = null;
    this._suppressMiniClickUntil = 0;

    const boards = [this.els.miniBoardDesktop, this.els.miniBoardMobile].filter(Boolean);
    for (const boardEl of boards) {
      boardEl.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
        const sqEl = e.target.closest('.mini-sq');
        if (!sqEl) return;
        const r = Number(sqEl.dataset.row);
        const c = Number(sqEl.dataset.col);
        this.miniDrag = { boardEl, r, c, startX: e.clientX, startY: e.clientY, dragging: false, ghost: null };
      });
    }

    const resolveBoardSq = (boardEl, clientX, clientY) => {
      const rect = boardEl.getBoundingClientRect();
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
      const dispC = Math.max(0, Math.min(7, Math.floor(((clientX - rect.left) / rect.width) * 8)));
      const dispR = Math.max(0, Math.min(7, Math.floor(((clientY - rect.top) / rect.height) * 8)));
      return {
        row: this.flipped ? 7 - dispR : dispR,
        col: this.flipped ? 7 - dispC : dispC,
      };
    };

    window.addEventListener('pointermove', (e) => {
      const d = this.miniDrag;
      if (!d) return;
      if (!d.dragging) {
        const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
        if (dist > 6 && this.canDragFrom(d.r, d.c)) {
          d.dragging = true;
          const piece = this.game?.grid?.[d.r]?.[d.c];
          if (piece) {
            const ghost = document.createElement('img');
            ghost.className = 'mini-drag-ghost';
            ghost.src = `/assets/images/${piece.color}-${piece.display_type}-alt.png`;
            ghost.draggable = false;
            document.body.appendChild(ghost);
            d.ghost = ghost;
          }
          this.handleDragStart(d.r, d.c);
        }
      }
      if (d.dragging) {
        if (d.ghost) {
          d.ghost.style.left = `${e.clientX}px`;
          d.ghost.style.top = `${e.clientY}px`;
        }
        const hov = resolveBoardSq(d.boardEl, e.clientX, e.clientY);
        d.boardEl.querySelectorAll('.mini-sq.drag-target').forEach((el) => el.classList.remove('drag-target'));
        if (hov) {
          const targetEl = d.boardEl.querySelector(`.mini-sq[data-row="${hov.row}"][data-col="${hov.col}"]`);
          if (targetEl) targetEl.classList.add('drag-target');
        }
      }
    });

    const finishMiniDrag = (e) => {
      const d = this.miniDrag;
      if (!d) return;
      this.miniDrag = null;
      if (d.ghost) d.ghost.remove();
      d.boardEl.querySelectorAll('.mini-sq.drag-target').forEach((el) => el.classList.remove('drag-target'));
      if (!d.dragging) return;
      this._suppressMiniClickUntil = performance.now() + 90;
      const dropSq = resolveBoardSq(d.boardEl, e.clientX, e.clientY);
      if (dropSq) {
        this.handleDragDrop({ row: d.r, col: d.c }, dropSq);
      } else {
        this.selectedSq = null;
        this.arena.syncHighlights(this.game, null);
        this.renderMiniBoards();
      }
    };

    window.addEventListener('pointerup', finishMiniDrag);
    window.addEventListener('pointercancel', finishMiniDrag);
  }

  handleSquareTap(r, c) {
    if (!this.game || this.isBusy) return;
    const disp = this.getDisplayState();
    if (disp && disp._isReviewing) {
      this.els.statusBanner.textContent = `Reviewing move ${disp._viewPly}/${disp._maxPly} — press ▶ or Live to resume play`;
      this.els.statusBanner.className = 'status-banner tone-blue';
      return;
    }

    if (this.game.state === 'SELECT_WHITE_HQ' || this.game.state === 'SELECT_BLACK_HQ') {
      const activeColor = this.game.state === 'SELECT_WHITE_HQ' ? 'white' : 'black';
      const expectedRow = activeColor === 'white' ? 6 : 1;
      const p = this.game.grid[r][c];
      if (p && p.color === activeColor && p.display_type === 'pawn' && r === expectedRow) {
        this.selectHQ(r, c);
      }
      return;
    }

    if (this.game.state !== 'PLAYING') return;

    if (this.selectedSq) {
      const [sr, sc] = this.selectedSq;
      const matches = this.game.legal_moves.filter(
        (m) => m.from_sq[0] === sr && m.from_sq[1] === sc && m.to_sq[0] === r && m.to_sq[1] === c
      );
      if (matches.length > 0) {
        if (matches.length > 1 && matches.some((m) => m.promotion_choice)) {
          this.openPromotionModal(matches);
        } else {
          this.submitMove([sr, sc], [r, c], matches[0].promotion_choice || null);
        }
        return;
      }
    }

    const clicked = this.game.grid[r][c];
    if (clicked && clicked.color === this.game.turn) {
      if (this.selectedSq && this.selectedSq[0] === r && this.selectedSq[1] === c) {
        this.selectedSq = null;
      } else {
        this.selectedSq = [r, c];
        this.handleSquareHover({ row: r, col: c });
      }
    } else {
      this.selectedSq = null;
    }
    this.arena.syncHighlights(this.game, this.selectedSq);
    this.renderMiniBoards();
  }

  renderMiniBoards() {
    const g = this.getDisplayState();
    if (!g) return;
    const targets = [this.els.miniBoardDesktop, this.els.miniBoardMobile].filter(Boolean);
    if (targets.length === 0) return;

    const hqRank = !g._isReviewing && g.state === 'SELECT_WHITE_HQ' ? 6 : !g._isReviewing && g.state === 'SELECT_BLACK_HQ' ? 1 : -1;
    const lastSet = new Set((g.last_move_squares || []).map((sq) => `${sq[0]},${sq[1]}`));

    const targetMap = new Map();
    if (!g._isReviewing && this.selectedSq && g.state === 'PLAYING') {
      const [sr, sc] = this.selectedSq;
      for (const m of g.legal_moves) {
        if (m.from_sq[0] === sr && m.from_sq[1] === sc) {
          const key = `${m.to_sq[0]},${m.to_sq[1]}`;
          if (!targetMap.has(key)) targetMap.set(key, m);
        }
      }
    }

    for (const boardEl of targets) {
      boardEl.innerHTML = '';
      for (let dispR = 0; dispR < 8; dispR++) {
        for (let dispC = 0; dispC < 8; dispC++) {
          const r = this.flipped ? 7 - dispR : dispR;
          const c = this.flipped ? 7 - dispC : dispC;
          const key = `${r},${c}`;

          const sq = document.createElement('div');
          sq.className = `mini-sq ${(r + c) % 2 === 0 ? 'light' : 'dark'}`;
          sq.dataset.row = r;
          sq.dataset.col = c;
          if (r === hqRank) sq.classList.add('hq-candidate');
          if (lastSet.has(key)) sq.classList.add('last-move');
          if (this.selectedSq && this.selectedSq[0] === r && this.selectedSq[1] === c) {
            sq.classList.add('selected');
          }
          if (g.king_in_check_sq && g.king_in_check_sq[0] === r && g.king_in_check_sq[1] === c) {
            sq.classList.add('in-check');
          }

          const p = g.grid[r][c];
          if (p) {
            const img = document.createElement('img');
            img.className = 'mini-piece';
            img.src = `/assets/images/${p.color}-${p.display_type}-alt.png`;
            img.alt = `${p.color} ${p.display_type}`;
            img.draggable = false;
            sq.appendChild(img);

            if (p.show_hq_badge) {
              const dot = document.createElement('span');
              dot.className = 'mini-hq-dot';
              sq.appendChild(dot);
            }
          }

          const tm = targetMap.get(key);
          if (tm) {
            const ind = document.createElement('span');
            if (tm.is_capture) ind.className = 'mini-cap';
            else ind.className = `mini-dot ${tm.reveals_hidden_queen ? 'reveal' : ''}`;
            sq.appendChild(ind);
          }

          sq.onclick = () => {
            if (performance.now() < (this._suppressMiniClickUntil || 0)) return;
            this.handleSquareTap(r, c);
          };
          boardEl.appendChild(sq);
        }
      }
    }
  }

  openPromotionModal(matches) {
    this.pendingPromoMoves = matches;
    const color = this.game.turn;
    this.els.promotionModal.querySelectorAll('.promo-choice').forEach((btn) => {
      const img = btn.querySelector('img');
      img.src = `/assets/images/${color}-${btn.dataset.promo}-warrior.png`;
    });
    this.els.promotionModal.classList.remove('hidden');
  }

  renderHUD() {
    if (!this.game) return;
    const g = this.game;
    const topIsBlack = !this.flipped;
    const topColor = topIsBlack ? 'black' : 'white';
    const bottomColor = topIsBlack ? 'white' : 'black';

    const blackLabel =
      g.game_mode === 'ai'
        ? `Black (Engine: ${g.difficulty.charAt(0).toUpperCase() + g.difficulty.slice(1)})`
        : 'Black (Player 2)';
    const whiteLabel = g.game_mode === 'ai' ? 'White (You)' : 'White (Player 1)';

    this.els.topPlayerName.textContent = topColor === 'black' ? blackLabel : whiteLabel;
    this.els.bottomPlayerName.textContent = bottomColor === 'white' ? whiteLabel : blackLabel;

    this.els.topHud.querySelector('.army-dot').className = `army-dot army-${topColor}`;
    this.els.bottomHud.querySelector('.army-dot').className = `army-dot army-${bottomColor}`;

    this.els.topHud.classList.toggle('active-turn', g.state === 'PLAYING' && g.turn === topColor);
    this.els.bottomHud.classList.toggle('active-turn', g.state === 'PLAYING' && g.turn === bottomColor);

    // Sync mobile compact HUDs
    if (this.els.topPlayerNameMobile) {
      const mTop = topColor === 'black' ? (g.game_mode === 'ai' ? 'Black Engine' : 'Black P2') : 'White';
      const mBot = bottomColor === 'white' ? (g.game_mode === 'ai' ? 'White' : 'White P1') : (g.game_mode === 'ai' ? 'Black Engine' : 'Black P2');
      this.els.topPlayerNameMobile.textContent = mTop;
      this.els.bottomPlayerNameMobile.textContent = mBot;
      this.els.topHudMobile.querySelector('.army-dot').className = `army-dot army-${topColor}`;
      this.els.bottomHudMobile.querySelector('.army-dot').className = `army-dot army-${bottomColor}`;
      this.els.topHudMobile.classList.toggle('active-turn', g.state === 'PLAYING' && g.turn === topColor);
      this.els.bottomHudMobile.classList.toggle('active-turn', g.state === 'PLAYING' && g.turn === bottomColor);
    }

    this.els.engineBadgeDesktop.textContent = `${g.engine} • ${g.difficulty_label}`;
    this.els.engineBadgeMobile.textContent = `${g.engine} • ${g.difficulty}`;
    this.els.btnMode.textContent = g.game_mode === 'ai' ? 'Mode: vs Engine' : 'Mode: 2-Player';
    this.els.btnDifficulty.textContent = `Engine: ${g.difficulty.charAt(0).toUpperCase() + g.difficulty.slice(1)}`;
    const activePlay = g.state === 'PLAYING';
    this.els.btnOfferDraw.disabled = !activePlay;
    this.els.btnOfferDraw.style.opacity = activePlay ? '1' : '0.5';
    this.els.btnResign.disabled = g.state === 'GAME_OVER';
    this.els.btnResign.style.opacity = g.state === 'GAME_OVER' ? '0.5' : '1';
  }

  renderClocks() {
    if (!this.game) return;
    const topIsBlack = !this.flipped;
    const topTime = topIsBlack ? this.blackClock : this.whiteClock;
    const bottomTime = topIsBlack ? this.whiteClock : this.blackClock;
    const topStr = this.formatTime(topTime);
    const bottomStr = this.formatTime(bottomTime);
    this.els.topClock.textContent = topStr;
    this.els.bottomClock.textContent = bottomStr;
    if (this.els.topClockMobile) {
      this.els.topClockMobile.textContent = topStr;
      this.els.bottomClockMobile.textContent = bottomStr;
    }
  }

  renderMoveLog() {
    if (!this.game) return;
    const list = this.els.moveLogList;
    const pairs = this.game.move_history || [];
    const totalPlies = pairs.reduce((acc, p) => acc + (p[1] ? 2 : 1), 0);
    const activePly = this.viewPly === null ? totalPlies : this.viewPly;
    this.els.moveCountBadge.textContent = `${totalPlies} ${totalPlies === 1 ? 'move' : 'moves'}`;

    if (pairs.length === 0) {
      list.innerHTML = `<div class="empty-log">No moves yet. Choose your Hidden Queen!</div>`;
      return;
    }

    list.innerHTML = pairs
      .map(([w, b], i) => {
        const wPly = i * 2 + 1;
        const bPly = i * 2 + 2;
        const wCell = `<span class="move-san ${activePly === wPly ? 'active-ply' : ''}" data-ply="${wPly}">${w}</span>`;
        const bCell = b ? `<span class="move-san ${activePly === bPly ? 'active-ply' : ''}" data-ply="${bPly}">${b}</span>` : '<span></span>';
        return `
        <div class="move-row">
          <span class="move-num">${i + 1}.</span>
          ${wCell}
          ${bCell}
        </div>`;
      })
      .join('');

    list.querySelectorAll('.move-san').forEach((el) => {
      el.onclick = () => this.jumpToPly(Number(el.dataset.ply));
    });

    const activeEl = list.querySelector('.move-san.active-ply');
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    } else {
      list.scrollTop = list.scrollHeight;
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.hqApp = new HiddenQueen3DApp();
});
