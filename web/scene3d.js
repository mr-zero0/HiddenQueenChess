/**
 * Photorealistic 3D Arena for Hidden Queen Chess (Three.js).
 * Features:
 * - Procedural Studio IBL Environment Reflections (PMREMGenerator) for realistic gold/steel gleam
 * - Procedural diffuse + bump stone/wood 3D board textures, corner rivets, and PCF soft shadows
 * - Floating golden battlefield embers & warm flickering arena atmosphere
 * - Responsive aspect-aware FOV so the full 8x8 board fits cleanly on portrait/landscape mobile & desktop
 * - Opening camera swoop, subtle move-follow camera drift, zoomed-in multi-clash duel camera,
 *   micro-hitstop impact punch, Hidden Queen transformation spotlight, and fallen-piece dissolve
 */
import * as THREE from 'three';
import { OrbitControls } from '/static/vendor/OrbitControls.js';
import { EffectComposer } from '/static/vendor/postprocessing/EffectComposer.js';
import { RenderPass } from '/static/vendor/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '/static/vendor/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '/static/vendor/postprocessing/OutputPass.js';
import { ShaderPass } from '/static/vendor/postprocessing/ShaderPass.js';
import {
  CinematicShader,
  DustSystem,
  FxLayer,
  LightShaft,
  SparkSystem,
  smoothNoise,
  styleForAttacker,
} from '/static/combat.js';
import { createMaterialLibrary } from '/static/materials.js';
import { createChessPiece, disposeChessPiece } from '/static/pieces.js';
import { getCrackTexture, getVolumeProfile, stageMarbleWarmup } from '/static/marbleduel.js';
import { createWarrior, loadWarriorModels } from '/static/warriors.js';
import { BoardReflection, addContactShadow, enableReflection, loadEnvironmentHDRI } from '/static/realism.js';
import { WarriorDuelDirector } from '/static/warriorduel.js';

// Board themes are real stone varieties: the light squares are always a pale marble, the dark
// squares either true black marble or the pale slab stained (lapis / rosso / verde antico).
const THEME_PALETTES = {
  battleground: { name: 'Nero Marquina', light: 0xffffff, dark: 0xffffff, darkFromBlack: true, inlay: 0xb8924e },
  ocean: { name: 'Lapis', light: 0xe4edf5, dark: 0x2e4f7c, darkFromBlack: false, inlay: 0xc9d2dc },
  wood: { name: 'Rosso Levanto', light: 0xf4e4cc, dark: 0x7a3a26, darkFromBlack: false, inlay: 0xc79a52 },
  forest: { name: 'Verde Antico', light: 0xecefdf, dark: 0x24503a, darkFromBlack: false, inlay: 0xb8924e },
};
const HALL_FOG = 0x1a1210;
// ~1080p worth of shaded pixels: full-screen HiDPI windows render at this and are upscaled.
// (MSAA keeps edges clean, so the upscale is barely visible.)
const RENDER_PIXEL_BUDGET = 1.7e6;
const DUEL_RES_SCALE = 0.8;
const PERF_SLOW_MS = 24; // below ~42 fps
const PERF_FAST_MS = 18; // vsync-bound at 60 Hz
const PERF_LEVELS = [
  { resScale: 1, noBlur: false, shadowSize: 2048, torchLights: true, reflection: 0.5, godRays: true, ao: true },
  { resScale: 0.88, noBlur: false, shadowSize: 2048, torchLights: false, reflection: 0.4, godRays: true, ao: true },
  { resScale: 0.76, noBlur: true, shadowSize: 1024, torchLights: false, reflection: 0, godRays: false, ao: false },
  { resScale: 0.64, noBlur: true, shadowSize: 1024, torchLights: false, reflection: 0, godRays: false, ao: false },
  { resScale: 0.52, noBlur: true, shadowSize: 1024, torchLights: false, reflection: 0, godRays: false, ao: false },
];
const CAMERA_MAX_Z = 18.2;
const CAMERA_MAX_Y = 14.4;

function fovForAspect(aspect) {
  if (aspect < 0.62) return 56;
  if (aspect < 0.95) return 46;
  return 38;
}

// Sculpted-piece stains per piece theme: tint over the marble texture plus the accent metal
const SCULPT_THEMES = {
  royal: { accent: 0xffffff, white: { tint: 0xffffff }, black: { tint: 0xffffff } },
  empire: { accent: 0xffe2a0, white: { tint: 0xf6e6c4, fromWhite: true }, black: { tint: 0x5a3a7e, fromWhite: true } },
  jade: { accent: 0xffd9a0, white: { tint: 0x9fd0b2, fromWhite: true }, black: { tint: 0x8a2a24, fromWhite: true } },
  frost: { accent: 0xc8d4e4, white: { tint: 0xdcecff, fromWhite: true }, black: { tint: 0xffffff } },
};

const PIECE_THEME_PALETTES = {
  royal: {
    white: { base: 0xded8ca, trim: 0xd9ad3b, trimHex: '#d4a638', emissive: 0x221704, tint: 0xffffff, bgStart: '#fffdf5', bgEnd: '#dfd4bd', glyph: '#231f1a' },
    black: { base: 0x20242d, trim: 0xb8292f, trimHex: '#c02b32', emissive: 0x200405, tint: 0xffffff, bgStart: '#2c313d', bgEnd: '#12151c', glyph: '#f4d584' },
  },
  empire: {
    white: { base: 0xf4e3b8, trim: 0xf5b700, trimHex: '#f5b700', emissive: 0x3b2700, tint: 0xfff3d4, bgStart: '#fff8e1', bgEnd: '#e6ca86', glyph: '#3d2800' },
    black: { base: 0x241a35, trim: 0x9b5de5, trimHex: '#9b5de5', emissive: 0x210d42, tint: 0xd7c4ff, bgStart: '#34244d', bgEnd: '#130c21', glyph: '#e5d4ff' },
  },
  jade: {
    white: { base: 0xc2dfd0, trim: 0x2ecc71, trimHex: '#2ecc71', emissive: 0x0a331d, tint: 0xd4fae6, bgStart: '#ecfdf3', bgEnd: '#a9d9be', glyph: '#0c3820' },
    black: { base: 0x2d1a18, trim: 0xe63946, trimHex: '#e63946', emissive: 0x3b090b, tint: 0xffc6bf, bgStart: '#452220', bgEnd: '#1a0b0a', glyph: '#ffb3b8' },
  },
  frost: {
    white: { base: 0xd4ebff, trim: 0x38bdf8, trimHex: '#38bdf8', emissive: 0x0b2c42, tint: 0xd6eeff, bgStart: '#f0f9ff', bgEnd: '#b8dbf5', glyph: '#0c3554' },
    black: { base: 0x241d19, trim: 0xf97316, trimHex: '#f97316', emissive: 0x3d1702, tint: 0xffd0ad, bgStart: '#3d291c', bgEnd: '#17100b', glyph: '#fed7aa' },
  },
};

const PIECE_GLYPHS = {
  king: '♚',
  queen: '♛',
  rook: '♜',
  bishop: '♝',
  knight: '♞',
  pawn: '♟',
};

const PIECE_HEIGHTS = {
  pawn: 1.08,
  rook: 1.24,
  knight: 1.26,
  bishop: 1.30,
  queen: 1.36,
  king: 1.44,
};

function easeOutCubic(t) {
  const c = Math.max(0, Math.min(1, t));
  return 1 - (1 - c) ** 3;
}

function easeInOutQuad(t) {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 2 * c * c : 1 - (-2 * c + 2) ** 2 / 2;
}

function createMedallionTexture(color, pieceType, pieceThemeId = 'royal') {
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');

  const pPal = (PIECE_THEME_PALETTES[pieceThemeId] || PIECE_THEME_PALETTES.royal)[color];
  const grad = ctx.createRadialGradient(54, 48, 8, 64, 64, 60);
  grad.addColorStop(0, pPal.bgStart);
  grad.addColorStop(1, pPal.bgEnd);

  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = pPal.trimHex;
  ctx.stroke();

  ctx.fillStyle = pPal.glyph;
  ctx.font = 'bold 74px "Segoe UI Symbol", "Noto Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(PIECE_GLYPHS[pieceType] || '♟', 64, 69);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildProceduralEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x1b2130);

  // Warm key studio panel
  const warmPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 10),
    new THREE.MeshBasicMaterial({ color: 0xffe4bd, side: THREE.DoubleSide })
  );
  warmPanel.position.set(8, 10, 8);
  warmPanel.lookAt(0, 0, 0);
  envScene.add(warmPanel);

  // Cool sky/rim panel
  const coolPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 10),
    new THREE.MeshBasicMaterial({ color: 0x7ea8ff, side: THREE.DoubleSide })
  );
  coolPanel.position.set(-9, 8, -9);
  coolPanel.lookAt(0, 0, 0);
  envScene.add(coolPanel);

  // Overhead soft dome light
  const topPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 12),
    new THREE.MeshBasicMaterial({ color: 0xe6ecf5, side: THREE.DoubleSide })
  );
  topPanel.position.set(0, 14, 0);
  topPanel.rotation.x = Math.PI / 2;
  envScene.add(topPanel);

  const envRT = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return envRT.texture;
}

// Soft radial contact shadow (a hard-edged disc reads as a sticker on the floor)
let contactShadowTexture = null;
function getContactShadowTexture() {
  if (contactShadowTexture) return contactShadowTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgb(255,255,255)');
  g.addColorStop(0.45, 'rgb(150,150,150)');
  g.addColorStop(1, 'rgb(0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  contactShadowTexture = new THREE.CanvasTexture(c);
  return contactShadowTexture;
}

export class Arena3D {
  constructor(containerEl, calloutLayerEl, callbacks) {
    this.container = containerEl;
    this.calloutLayer = calloutLayerEl;
    this.callbacks = callbacks;
    this.flipped = false;
    this.themeId = 'battleground';
    this.pieceThemeId = 'royal';
    this.cameraPreset = 'battle';
    this.selectedSqKey = null;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c0807);
    this.baseFogDensity = 0.018;
    this.scene.fog = new THREE.FogExp2(HALL_FOG, this.baseFogDensity);

    const w = Math.max(1, containerEl.clientWidth);
    const h = Math.max(1, containerEl.clientHeight);
    this.baseFov = fovForAspect(w / h);
    this.camera = new THREE.PerspectiveCamera(this.baseFov, w / h, 0.1, 90);
    this.camera.position.set(0, 8.2, 8.6);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    // Render resolution: capped to a pixel budget (a 1080p frame) so a full-screen HiDPI window
    // doesn't shade 3x the pixels, then scaled by the adaptive governor (see updatePerfGovernor).
    this.isLowPower = Math.min(w, h) < 600 || (navigator.hardwareConcurrency || 8) <= 4;
    this.perf = {
      resScale: this.isLowPower ? 0.85 : 1,
      level: 0,
      ceiling: 0,
      accMs: 0,
      frames: 0,
      badWindows: 0,
      goodWindows: 0,
      warmupMs: 3500,
    };
    this.renderer.setPixelRatio(this.computePixelRatio(w, h));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Shadows are only re-rendered while something moves (see animateLoop): the board is static
    // most of the time, and re-drawing every piece into the shadow map each frame doubled the cost.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.shadowHoldFrames = 60;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    containerEl.appendChild(this.renderer.domElement);

    // HDR bloom, only switched on during fights: sparks, contact flashes and blade swipes glow
    // like real hot metal and light instead of flat sprites.
    // 2x MSAA is plenty here: fighters are alpha-cut cards and the frame is graded and grained.
    const composerTarget = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 2 });
    // scene depth for the duel's depth of field (read by the cinematic pass)
    composerTarget.depthTexture = new THREE.DepthTexture(w, h);
    this.composer = new EffectComposer(this.renderer, composerTarget);
    // the composer's second buffer is a clone that would share the first one's depth image
    this.composer.renderTarget2.depthTexture = new THREE.DepthTexture(w, h);
    const scenePass = new RenderPass(this.scene, this.camera);
    // the depth of field reads the depth of whichever buffer the scene was just drawn into
    const renderScene = scenePass.render.bind(scenePass);
    scenePass.render = (renderer, writeBuffer, readBuffer, ...rest) => {
      const cine = this.cinematicPass.uniforms;
      cine.tDepth.value = readBuffer.depthTexture;
      cine.uTexel.value.set(1 / readBuffer.width, 1 / readBuffer.height);
      cine.uMaxBlur.value = 7 * (readBuffer.height / 1080);
      return renderScene(renderer, writeBuffer, readBuffer, ...rest);
    };
    this.composer.addPass(scenePass);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0, 0.5, 1.45);
    // Bloom is a wide blur anyway: start its mip chain at quarter resolution instead of half.
    const bloomSetSize = this.bloomPass.setSize.bind(this.bloomPass);
    this.bloomPass.setSize = (bw, bh) => bloomSetSize(Math.max(2, Math.round(bw / 2)), Math.max(2, Math.round(bh / 2)));
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    // Film look during duels: grain, grade, lens vignette and impact chromatic aberration
    this.cinematicPass = new ShaderPass(CinematicShader);
    this.cinematicPass.uniforms.uTexel.value = new THREE.Vector2(1 / w, 1 / h);
    this.composer.addPass(this.cinematicPass);

    // Shared PBR surfaces (marble, gold, stone, velvet) for board, pieces and hall
    this.matLib = createMaterialLibrary(this.renderer);

    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.textureLoader = new THREE.TextureLoader();
    this.warriorTextures = new Map();
    this.medallionTextures = new Map();
    this.preloadWarriorTextures();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    // Board is locked — camera only moves automatically during move & fight animations
    this.controls.enabled = false;
    this.controls.enableRotate = false;
    this.controls.enableZoom = false;
    this.controls.enablePan = false;
    this.controls.enableDamping = false;
    this.controls.target.set(0, 0.2, 0);
    this.duelVignette = document.getElementById('duelVignette');

    this.setupLighting();
    this.buildBoard();
    this.buildHall();
    this.buildAmbientEmbers();

    this.pieceGroup = new THREE.Group();
    this.scene.add(this.pieceGroup);
    this.pieceMeshes = new Map();

    this.highlightGroup = new THREE.Group();
    this.scene.add(this.highlightGroup);
    this.hqPulseMeshes = [];
    this.targetPulseMeshes = [];
    this.hqCandidateRank = -1;
    this.hqHoverCol = -1;

    this.vfxGroup = new THREE.Group();
    this.scene.add(this.vfxGroup);
    this.sparks = new SparkSystem(this.scene);
    this.shaft = new LightShaft(this.scene);
    this.shaftAmount = 0;
    this.dust = new DustSystem(this.scene);
    this.fx = new FxLayer(this.scene);
    this.activeAnim = null;
    this.particles = [];
    this.slashes = [];
    this.shockwaves = [];
    this.callouts = [];
    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this.cameraNudge = new THREE.Vector3();
    this.cameraNudgeTarget = new THREE.Vector3();

    this.impactLight = new THREE.PointLight(0xffaa44, 0, 6.5);
    this.impactLight.position.set(0, 1.2, 0);
    this.scene.add(this.impactLight);

    this.duelSpot = new THREE.SpotLight(0xfff1d6, 0, 16, Math.PI / 6, 0.78, 1.15);
    this.duelSpot.position.set(0, 4.6, 0);
    this.scene.add(this.duelSpot);
    this.scene.add(this.duelSpot.target);

    // polished board: pieces and fighters mirrored in the marble (realism.js)
    this.boardReflection = new BoardReflection(this.renderer, this.scene);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = null;
    this.bindPointerEvents();

    new ResizeObserver(() => this.handleResize()).observe(containerEl);
    this.handleResize();

    this.lastFrameTime = performance.now();
    this.elapsedTotal = 0;
    this.playIntroSwoop();
    this.animateLoop();
  }

  preloadWarriorTextures() {
    const colors = ['white', 'black'];
    const types = ['pawn', 'rook', 'knight', 'bishop', 'queen', 'king'];
    for (const c of colors) {
      for (const t of types) {
        const key = `${c}:${t}`;
        const tex = this.textureLoader.load(`/assets/images/${c}-${t}-warrior.png`);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(8, this.maxAnisotropy);
        this.warriorTextures.set(key, tex);
        this.medallionTextures.set(key, createMedallionTexture(c, t, this.pieceThemeId));
      }
    }
  }

  setPieceTheme(themeId, grid = null) {
    if (!PIECE_THEME_PALETTES[themeId]) return;
    this.pieceThemeId = themeId;
    for (const c of ['white', 'black']) {
      for (const t of ['pawn', 'rook', 'knight', 'bishop', 'queen', 'king']) {
        const key = `${c}:${t}`;
        this.medallionTextures.set(key, createMedallionTexture(c, t, themeId));
      }
    }
    if (grid) {
      this.syncBoardPieces(grid);
    } else {
      this.pieceMeshes.forEach((mesh) => this.applyPieceThemeTo(mesh, mesh.userData.color));
    }
  }

  setupLighting() {
    // Torch-lit hall: warm low ambient, one warm high "chandelier" key that casts the piece
    // shadows, and cool moonlight from the windows as a rim.
    this.hemiBase = 0.48;
    this.keyBase = 2.2;
    this.hemiLight = new THREE.HemisphereLight(0xffe0bd, 0x24160e, this.hemiBase);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffe2b8, this.keyBase);
    const key = this.keyLight;
    key.position.set(5, 13, 6.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 3;
    key.shadow.normalBias = 0.02;
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 32;
    const d = 5.8;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0004;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x9fb8ff, 0.55);
    rim.position.set(-9, 7, -6);
    this.scene.add(rim);
    // (No extra centre point light: every point light is shaded per pixel on every marble
    // surface; the hemisphere fill carries that warmth instead.)
    this.centerGlow = null;
  }

  // The hall streams in after the board: the game is playable on the first frame, then the
  // castle, torches and hall-captured reflections arrive a moment later.
  buildHall() {
    this.hall = null;
    this.scene.environment = buildProceduralEnvironment(this.renderer);
    this.scene.environmentIntensity = 0.85;
    import('/static/environment.js')
      .then(({ ThroneHall }) => {
        this.hall = new ThroneHall(this.scene, this.matLib, { quality: this.isLowPower ? 'low' : 'high' });
        const envScene = this.hall.getEnvironmentScene?.();
        if (envScene) {
          const pmrem = new THREE.PMREMGenerator(this.renderer);
          const prev = this.scene.environment;
          this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
          pmrem.dispose();
          prev?.dispose?.();
        }
        if (this.activeAnim?.duel) this.hall.setFocus(1);
        const perfCfg = PERF_LEVELS[this.perf.level];
        if (!perfCfg.torchLights) this.hall.setTorchLights(false);
        this.hall.setAtmosphere?.({ godRays: perfCfg.godRays, ao: perfCfg.ao });
        this.boardReflection?.enableLights();
        // a real photographed environment, when installed, replaces the captured hall lighting
        loadEnvironmentHDRI(this.renderer, this.scene)
          .catch((err) => console.warn('Environment HDRI not loaded', err));
        // optional sculpted glTF warrior models from /static/models/manifest.json
        loadWarriorModels()
          .catch((err) => console.warn('Warrior glTF models not loaded', err));
        this.schedulePrewarm();
      })
      .catch((err) => console.error('Throne hall failed to load', err));
  }

  // Polished marble board: every square is cut from a different part of the slab (its own UV
  // window), set into a brass inlay grid, framed by a bevelled dark-marble border on a plinth.
  buildBoard() {
    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);
    const lib = this.matLib;

    this.lightTileMat = lib.whiteMarble.clone();
    this.darkTileMat = lib.blackMarble.clone();

    const rand = (() => {
      let a = 1337;
      return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    })();

    const tileSize = 0.985;
    const tileH = 0.06;
    const baseTile = new THREE.BoxGeometry(tileSize, tileH, tileSize);
    this.tileMeshes = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const isLight = (r + c) % 2 === 0;
        const geo = baseTile.clone();
        const uv = geo.attributes.uv;
        const scale = 0.42 + rand() * 0.12;
        const ox = rand() * 4;
        const oy = rand() * 4;
        const swap = rand() > 0.5;
        for (let i = 0; i < uv.count; i++) {
          let u = uv.getX(i);
          let v = uv.getY(i);
          if (swap) [u, v] = [v, u];
          uv.setXY(i, u * scale + ox, v * scale + oy);
        }
        const tile = new THREE.Mesh(geo, isLight ? this.lightTileMat : this.darkTileMat);
        const pos = this.sqToWorld(r, c);
        tile.position.set(pos.x, 0.03 - tileH / 2, pos.z);
        tile.receiveShadow = true;
        tile.userData = { row: r, col: c };
        this.boardGroup.add(tile);
        this.tileMeshes.push(tile);
      }
    }
    baseTile.dispose();

    // Brass inlay showing through the hairline joints between squares
    this.inlayMat = lib.gold.clone();
    this.inlayMat.color.setHex(0xb8924e);
    const inlay = new THREE.Mesh(new THREE.BoxGeometry(8.04, 0.05, 8.04), this.inlayMat);
    inlay.position.y = 0.0;
    inlay.receiveShadow = true;
    this.boardGroup.add(inlay);

    // Bevelled frame (a square ring) in dark veined marble
    const ring = (outer, inner) => {
      const shape = new THREE.Shape();
      shape.moveTo(-outer, -outer);
      shape.lineTo(outer, -outer);
      shape.lineTo(outer, outer);
      shape.lineTo(-outer, outer);
      shape.lineTo(-outer, -outer);
      const hole = new THREE.Path();
      hole.moveTo(-inner, -inner);
      hole.lineTo(-inner, inner);
      hole.lineTo(inner, inner);
      hole.lineTo(inner, -inner);
      hole.lineTo(-inner, -inner);
      shape.holes.push(hole);
      return shape;
    };
    const extrudeRing = (outer, inner, depth, bevel) => {
      const geo = new THREE.ExtrudeGeometry(ring(outer, inner), {
        depth,
        bevelEnabled: bevel > 0,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 3,
        curveSegments: 1,
      });
      geo.rotateX(-Math.PI / 2);
      geo.computeVertexNormals();
      return geo;
    };
    const frameMat = lib.frameMarble.clone();
    for (const key of ['map', 'normalMap', 'roughnessMap']) {
      if (!frameMat[key]) continue;
      frameMat[key] = frameMat[key].clone();
      frameMat[key].repeat.set(0.16, 0.16);
      frameMat[key].needsUpdate = true;
    }
    this.frameMat = frameMat;
    const frameTop = 0.05;
    const frameDepth = 0.3;
    const frameBevel = 0.035;
    this.frameMesh = new THREE.Mesh(extrudeRing(4.62, 4.06, frameDepth, frameBevel), frameMat);
    this.frameMesh.position.y = frameTop - frameDepth - frameBevel;
    this.frameMesh.castShadow = true;
    this.frameMesh.receiveShadow = true;
    this.boardGroup.add(this.frameMesh);
    this.frameTopY = frameTop;

    // Gold fillet where the frame meets the squares, and a gold band around the outer edge
    this.trimMat = lib.gold.clone();
    this.trimMesh = new THREE.Mesh(extrudeRing(4.11, 4.02, 0.02, 0.006), this.trimMat);
    this.trimMesh.position.y = frameTop - 0.016;
    this.trimMesh.castShadow = true;
    this.boardGroup.add(this.trimMesh);
    const band = new THREE.Mesh(extrudeRing(4.70, 4.6, 0.05, 0.008), this.trimMat);
    band.position.y = -0.2;
    this.boardGroup.add(band);

    // Stepped plinth down to the dais
    const plinthMat = lib.frameMarble.clone();
    plinthMat.color.setHex(0x8a7a70);
    const plinthUpper = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.3, 9.5), plinthMat);
    plinthUpper.position.y = -0.43;
    plinthUpper.receiveShadow = true;
    plinthUpper.castShadow = true;
    this.boardGroup.add(plinthUpper);
    const plinthBase = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.22, 10.0), plinthMat);
    plinthBase.position.y = -0.69;
    plinthBase.receiveShadow = true;
    this.boardGroup.add(plinthBase);
    this.plinthMesh = plinthUpper;

    // Gold rosettes at the frame corners
    const rosetteGeo = new THREE.CylinderGeometry(0.15, 0.17, 0.035, 32);
    const bossGeo = new THREE.SphereGeometry(0.075, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    for (const [sx, sz] of [[-4.34, -4.34], [4.34, -4.34], [-4.34, 4.34], [4.34, 4.34]]) {
      const rosette = new THREE.Mesh(rosetteGeo, this.trimMat);
      rosette.position.set(sx, frameTop + 0.016, sz);
      rosette.castShadow = true;
      this.boardGroup.add(rosette);
      const boss = new THREE.Mesh(bossGeo, this.trimMat);
      boss.position.set(sx, frameTop + 0.03, sz);
      this.boardGroup.add(boss);
    }

    this.applyBoardTheme();
    this.buildCoordLabels();
  }

  applyBoardTheme() {
    const pal = THEME_PALETTES[this.themeId] || THEME_PALETTES.battleground;
    const lib = this.matLib;
    const src = pal.darkFromBlack ? lib.blackMarble : lib.whiteMarble;
    for (const key of ['map', 'normalMap', 'roughnessMap']) {
      this.darkTileMat[key] = src[key];
    }
    this.darkTileMat.color.setHex(pal.dark);
    this.darkTileMat.clearcoat = pal.darkFromBlack ? 0.7 : 0.62;
    this.darkTileMat.needsUpdate = true;
    this.lightTileMat.color.setHex(pal.light);
    this.inlayMat.color.setHex(pal.inlay);
  }

  buildAmbientEmbers() {
    this.embers = [];
    // A few torch embers drifting over the board (the hall supplies the dust motes)
    const emberGeo = new THREE.SphereGeometry(0.014, 5, 5);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xffa640 : 0xffd97d,
        transparent: true,
        opacity: 0.25 + Math.random() * 0.4,
      });
      const m = new THREE.Mesh(emberGeo, mat);
      const x = (Math.random() - 0.5) * 10.5;
      const y = 0.25 + Math.random() * 3.0;
      const z = (Math.random() - 0.5) * 10.5;
      m.position.set(x, y, z);
      this.scene.add(m);
      this.embers.push({
        mesh: m,
        baseX: x,
        baseZ: z,
        speedY: 0.16 + Math.random() * 0.24,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  buildCoordLabels() {
    if (this.coordGroup) this.boardGroup.remove(this.coordGroup);
    this.coordGroup = new THREE.Group();
    this.boardGroup.add(this.coordGroup);

    const makeTextPlane = (txt) => {
      // Gold leaf letters inlaid into the frame marble
      const cv = document.createElement('canvas');
      cv.width = 128;
      cv.height = 128;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 72px Cinzel, "Cormorant Garamond", Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, 64, 68);
      const tex = new THREE.CanvasTexture(cv);
      tex.anisotropy = 4;
      const mat = new THREE.MeshStandardMaterial({
        color: 0xd9b26a,
        alphaMap: tex,
        transparent: true,
        metalness: 0.85,
        roughness: 0.3,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), mat);
      mesh.rotation.x = -Math.PI / 2;
      if (this.flipped) mesh.rotation.z = Math.PI;
      return mesh;
    };

    for (let i = 0; i < 8; i++) {
      const fm = makeTextPlane(String.fromCharCode(97 + i));
      fm.position.set(i - 3.5, this.frameTopY + 0.002, this.flipped ? -4.34 : 4.34);
      this.coordGroup.add(fm);

      const rm = makeTextPlane(String(8 - i));
      rm.position.set(this.flipped ? 4.34 : -4.34, this.frameTopY + 0.002, i - 3.5);
      this.coordGroup.add(rm);
    }
  }

  createWarriorStandee(color, pieceType, isHiddenQueenBadge = false) {
    const root = new THREE.Group();
    const isWhite = color === 'white';
    const key = `${color}:${pieceType}`;
    const warriorTex = this.warriorTextures.get(key);
    const medalTex = this.medallionTextures.get(key);

    const pPal = (PIECE_THEME_PALETTES[this.pieceThemeId] || PIECE_THEME_PALETTES.royal)[color];
    const baseColor = pPal.base;
    const trimColor = pPal.trim;
    const baseMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.42, metalness: 0.35, transparent: true });
    const trimMat = new THREE.MeshStandardMaterial({
      color: trimColor,
      roughness: 0.22,
      metalness: 0.88,
      emissive: pPal.emissive,
      transparent: true,
    });

    const radius = pieceType === 'king' || pieceType === 'queen' ? 0.37 : pieceType === 'pawn' ? 0.31 : 0.35;
    const plinthH = pieceType === 'king' ? 0.14 : pieceType === 'pawn' ? 0.09 : 0.12;

    const pedestal = new THREE.Group();
    if (pieceType === 'rook') {
      const block = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.96, radius * 1.04, plinthH, 8), baseMat);
      block.position.y = plinthH * 0.5;
      block.castShadow = true;
      block.receiveShadow = true;
      pedestal.add(block);
    } else {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.92, radius * 1.02, plinthH, 24), baseMat);
      disc.position.y = plinthH * 0.5;
      disc.castShadow = true;
      disc.receiveShadow = true;
      pedestal.add(disc);
    }

    const trimRing = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.90, 0.022, 8, 28), trimMat);
    trimRing.rotation.x = Math.PI / 2;
    trimRing.position.y = plinthH * 0.88;
    pedestal.add(trimRing);

    const medalGroup = new THREE.Group();
    const medalGeo = new THREE.CircleGeometry(0.145, 20);
    const medalMat = new THREE.MeshBasicMaterial({ map: medalTex, transparent: true });
    const medalFront = new THREE.Mesh(medalGeo, medalMat);
    medalFront.position.set(0, plinthH + 0.08, radius * 0.86);
    medalFront.rotation.x = -0.35;

    const medalBack = new THREE.Mesh(medalGeo, medalMat);
    medalBack.position.set(0, plinthH + 0.08, -radius * 0.86);
    medalBack.rotation.y = Math.PI;
    medalBack.rotation.x = -0.35;
    medalGroup.add(medalFront);
    medalGroup.add(medalBack);

    const billboardGroup = new THREE.Group();
    billboardGroup.add(medalGroup);

    const h = PIECE_HEIGHTS[pieceType] || 1.15;
    const w = h * 0.95;
    const cardGeo = new THREE.PlaneGeometry(w, h, 8, 12);
    const basePositions = new Float32Array(cardGeo.attributes.position.array);
    const cardMat = new THREE.MeshStandardMaterial({
      color: pPal.tint,
      map: warriorTex,
      emissiveMap: warriorTex,
      emissive: new THREE.Color(pPal.tint),
      emissiveIntensity: 0.45,
      roughness: 0.55,
      metalness: 0.08,
      alphaTest: 0.38,
      transparent: true,
      side: THREE.DoubleSide,
    });
    const cardMesh = new THREE.Mesh(cardGeo, cardMat);
    const boardCardY = plinthH + h * 0.48;
    const groundCardY = h * 0.46;
    cardMesh.position.y = boardCardY;
    cardMesh.castShadow = true;
    cardMesh.customDepthMaterial = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: warriorTex,
      alphaTest: 0.38,
    });
    billboardGroup.add(cardMesh);

    // Soft grounded shadow disc used when warrior dismounts pedestal onto stone ground
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x050608,
      alphaMap: getContactShadowTexture(),
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.36, 20), shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.015;
    shadowDisc.visible = false;
    root.add(shadowDisc);

    // 3D Articulated Combat Rig: Flowing Cloth Cape, Armored Sword Arm, Shield Arm & Forged Weaponry
    const steelMat = new THREE.MeshStandardMaterial({
      color: isWhite ? 0xf2f6fc : 0xb0bac9,
      metalness: 0.94,
      roughness: 0.14,
      transparent: true,
    });
    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: isWhite ? 0x4b5563 : 0x1f242d,
      metalness: 0.85,
      roughness: 0.34,
      transparent: true,
    });
    const capeMat = new THREE.MeshStandardMaterial({
      color: isWhite ? 0x1d2b44 : 0x3b0f16,
      roughness: 0.78,
      metalness: 0.08,
      side: THREE.DoubleSide,
      transparent: true,
    });
    const trailMat = new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const cloakGeo = new THREE.PlaneGeometry(w * 0.56, h * 0.72, 6, 8);
    const cloakBasePositions = new Float32Array(cloakGeo.attributes.position.array);
    const cloakMesh = new THREE.Mesh(cloakGeo, capeMat);
    cloakMesh.position.set(0, h * 0.38, -0.055);
    cloakMesh.castShadow = true;

    const duelGearGroup = new THREE.Group();
    duelGearGroup.visible = false;
    duelGearGroup.add(cloakMesh);

    // 3D Sculpted Torso Cuirass & Armored Belt for Volumetric 3/4 Stance Depth
    const armorChest = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.20, w * 0.16, h * 0.34, 8), darkSteelMat);
    armorChest.scale.set(1.1, 1.0, 0.45);
    armorChest.position.set(0, h * 0.48, 0.01);
    const armorBelt = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.17, w * 0.18, h * 0.08, 8), trimMat);
    armorBelt.scale.set(1.1, 1.0, 0.48);
    armorBelt.position.set(0, h * 0.32, 0.015);
    duelGearGroup.add(armorChest, armorBelt);

    // Armored Sword/Weapon Arm pivoting at Shoulder
    const swordArm = new THREE.Group();
    swordArm.position.set(0.16, h * 0.55, 0.08);
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), trimMat);
    pauldron.scale.set(1.15, 0.85, 0.95);
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.026, 0.24, 8), darkSteelMat);
    forearm.position.set(0.05, 0.08, 0.03);
    forearm.rotation.z = -0.45;
    swordArm.add(pauldron, forearm);

    const duelWeapon = new THREE.Group();
    duelWeapon.position.set(0.12, 0.16, 0.05);
    const trailLen = pieceType === 'knight' ? 1.15 : pieceType === 'king' || pieceType === 'queen' ? 0.98 : 0.82;
    let orbMat = null;
    if (pieceType === 'rook') {
      // Heavy Halberd / War-Axe
      const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.94, 8), darkSteelMat);
      haft.position.y = 0.42;
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.09, 8), trimMat);
      collar.position.y = 0.72;
      const axeBlade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.20, 0.026), steelMat);
      axeBlade.position.set(0.09, 0.76, 0);
      const spearTip = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.16, 4), steelMat);
      spearTip.position.y = 0.95;
      duelWeapon.add(haft, collar, axeBlade, spearTip);
    } else if (pieceType === 'knight') {
      // Fluted Cavalry War-Lance with Pennant
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.044, 0.22, 8), trimMat);
      grip.position.y = 0.08;
      const lance = new THREE.Mesh(new THREE.ConeGeometry(0.048, 1.12, 8), steelMat);
      lance.position.y = 0.68;
      const pennant = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.09), capeMat);
      pennant.position.set(-0.08, 0.88, 0);
      duelWeapon.add(grip, lance, pennant);
    } else if (pieceType === 'bishop') {
      // Runed Consecrated Battle-Staff
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.96, 8), trimMat);
      staff.position.y = 0.44;
      orbMat = new THREE.MeshStandardMaterial({ color: trimColor, emissive: trimColor, emissiveIntensity: 2.0, transparent: true });
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), orbMat);
      orb.position.y = 0.95;
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.10, 0.014, 6, 18), trimMat);
      halo.position.y = 0.95;
      halo.rotation.x = Math.PI / 3;
      duelWeapon.add(staff, orb, halo);
    } else {
      // Forged Steel Double-Edged Sword / Royal Greatsword with Crossguard & Fuller
      const bladeLen = pieceType === 'king' || pieceType === 'queen' ? 0.94 : 0.76;
      const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), trimMat);
      pommel.position.y = -0.04;
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.020, 0.11, 8), darkSteelMat);
      grip.position.y = 0.02;
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.030, 0.042), trimMat);
      guard.position.y = 0.08;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.046, bladeLen, 0.016), steelMat);
      blade.position.y = bladeLen * 0.5 + 0.08;
      const fuller = new THREE.Mesh(new THREE.BoxGeometry(0.014, bladeLen * 0.72, 0.020), darkSteelMat);
      fuller.position.y = bladeLen * 0.44 + 0.08;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.12, 4), steelMat);
      tip.rotation.y = Math.PI / 4;
      tip.position.y = bladeLen + 0.13;
      duelWeapon.add(pommel, grip, guard, blade, fuller, tip);
    }

    // Swept 3D Weapon Blur Ribbon for dynamic sword arcs
    const weaponTrail = new THREE.Mesh(
      new THREE.RingGeometry(trailLen * 0.45, trailLen * 1.02, 22, 1, -0.35, Math.PI * 0.72),
      trailMat
    );
    weaponTrail.position.y = 0.08;
    weaponTrail.visible = false;
    duelWeapon.add(weaponTrail);

    swordArm.add(duelWeapon);
    duelGearGroup.add(swordArm);

    // Armored Shield Arm with Embossed Kite Shield
    const shieldArm = new THREE.Group();
    shieldArm.position.set(0.14, h * 0.43, 0.15);
    const duelShield = new THREE.Group();
    const shieldRim = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.125, 0.36, 6), trimMat);
    shieldRim.scale.set(1, 1, 0.22);
    const shieldFace = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.10, 0.30, 6), darkSteelMat);
    shieldFace.scale.set(1, 1, 0.25);
    shieldFace.position.z = 0.012;
    const shieldBoss = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), trimMat);
    shieldBoss.scale.set(1, 1, 0.5);
    shieldBoss.position.z = 0.035;
    duelShield.add(shieldRim, shieldFace, shieldBoss);
    shieldArm.add(duelShield);
    duelGearGroup.add(shieldArm);
    billboardGroup.add(duelGearGroup);

    let hqHalo = null;
    if (isHiddenQueenBadge) {
      hqHalo = new THREE.Group();
      hqHalo.position.y = plinthH + h + 0.14;
      const haloMat = new THREE.MeshStandardMaterial({
        color: 0xffd700,
        emissive: 0xffaa00,
        emissiveIntensity: 1.4,
        metalness: 0.9,
        roughness: 0.15,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.02, 8, 24), haloMat);
      ring.rotation.x = Math.PI / 2;
      hqHalo.add(ring);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.085, 5), haloMat);
        sp.position.set(Math.cos(a) * 0.13, 0.05, Math.sin(a) * 0.13);
        hqHalo.add(sp);
      }
      root.add(hqHalo);
    }

    root.add(pedestal);
    root.add(billboardGroup);
    root.userData = {
      billboardGroup,
      cardMesh,
      basePositions,
      cloakMesh,
      cloakBasePositions,
      cardW: w,
      cardH: h,
      boardCardY,
      groundCardY,
      pedestal,
      medalGroup,
      shadowDisc,
      duelGearGroup,
      swordArm,
      shieldArm,
      duelWeapon,
      duelShield,
      weaponTrail,
      trailMat,
      hqHalo,
      color,
      pieceType,
      idlePhase: Math.random() * Math.PI * 2,
      fadeMaterials: [baseMat, trimMat, medalMat, cardMat, steelMat, darkSteelMat, capeMat, shadowMat, ...(orbMat ? [orbMat] : [])],
    };
    return root;
  }

  // Fighters step down onto the stone as their photographic warriors only: the primitive
  // cuirass/shield/arm overlay reads as fake next to real armour, so it stays hidden in duels.
  prepareFighter(mesh) {
    const ud = mesh?.userData;
    if (!ud) return;
    ud.pedestal.visible = false;
    ud.medalGroup.visible = false;
    ud.shadowDisc.visible = true;
    ud.shadowDisc.material.opacity = 0.45;
    ud.duelGearGroup.visible = false;
    if (ud.hqHalo) ud.hqHalo.visible = false;
    ud.cardMesh.position.y = ud.groundCardY;
    // Less self-glow so the spotlight and impact flashes actually shape the fighters
    ud.cardMesh.material.emissiveIntensity = 0.2;
  }

  remountFighter(mesh) {
    const ud = mesh?.userData;
    if (!ud) return;
    ud.pedestal.visible = true;
    ud.medalGroup.visible = true;
    ud.shadowDisc.visible = false;
    ud.cardMesh.position.y = ud.boardCardY;
    ud.cardMesh.material.emissiveIntensity = 0.45;
    ud.billboardGroup.rotation.z = 0;
    mesh.position.y = 0.03;
  }

  flashImpactLight(pos, color, intensity) {
    this.impactLight.color.setHex(color);
    this.impactLight.position.set(pos.x, pos.y + 0.25, pos.z);
    this.impactLight.intensity = intensity;
  }

  morphFighter(oldMesh, pieceType, color, isReveal) {
    const pos = oldMesh.position.clone();
    this.vfxGroup.remove(oldMesh);
    const mesh = this.createWarriorStandee(color, pieceType, false);
    mesh.position.copy(pos);
    this.orientStandeeTowardCamera(mesh);
    this.vfxGroup.add(mesh);
    if (isReveal) {
      this.spawnReveal3D(pos.x, pos.z);
    } else {
      this.fx.spawnFlash(new THREE.Vector3(pos.x, 0.7, pos.z), { size: 1.4, life: 0.18, color: [4, 3.6, 2.6] });
      this.dust.emit(pos.x, 0.03, pos.z, 6, { spread: 0.4 });
    }
    // The duel camera owns shake during fights (smooth trauma, not per-frame jitter)
    this.shakeTimer = 0;
    return mesh;
  }

  // Hidden Queen reveal / promotion mid-fight: the marble piece is re-carved in a burst of light
  morphMarble(oldMesh, pieceType, color, isReveal) {
    const mesh = this.createBoardPiece(color, pieceType, false);
    mesh.position.copy(oldMesh.position);
    mesh.quaternion.copy(oldMesh.quaternion);
    this.disposeMover(oldMesh);
    this.vfxGroup.add(mesh);
    const pos = mesh.position;
    if (isReveal) {
      this.spawnReveal3D(pos.x, pos.z);
    } else {
      this.fx.spawnFlash(new THREE.Vector3(pos.x, 0.6, pos.z), { size: 1.2, life: 0.16, color: [4, 3.6, 2.6] });
      this.dust.emit(pos.x, 0.03, pos.z, 6, { spread: 0.4 });
    }
    this.shakeTimer = 0;
    return mesh;
  }

  // For a capture the marble pieces come alive as armoured statue warriors (warriors.js)
  createWarriorPiece(color, type) {
    const w = createWarrior(type, color, this.matLib);
    const ud = w.userData;
    ud.sculpted = true;
    ud.baseYaw = color === 'white' ? Math.PI : 0;
    w.rotation.y = ud.baseYaw;
    this.applyPieceThemeTo(w, color);
    enableReflection(w);
    if (ud.horse) addContactShadow(w, { sx: 0.5, sz: 0.95, opacity: 0.55 });
    else addContactShadow(w, { sx: 0.62, opacity: 0.5 });
    return w;
  }

  // Hidden Queen reveal / promotion mid-fight: the warrior is re-carved in a burst of light
  morphWarrior(oldMesh, pieceType, color, isReveal) {
    const mesh = this.createWarriorPiece(color, pieceType);
    mesh.position.copy(oldMesh.position);
    mesh.quaternion.copy(oldMesh.quaternion);
    this.disposeMover(oldMesh);
    this.vfxGroup.add(mesh);
    const pos = mesh.position;
    if (isReveal) {
      this.spawnReveal3D(pos.x, pos.z);
    } else {
      this.fx.spawnFlash(new THREE.Vector3(pos.x, 0.6, pos.z), { size: 1.2, life: 0.16, color: [4, 3.6, 2.6] });
      this.dust.emit(pos.x, 0.03, pos.z, 6, { spread: 0.4 });
    }
    this.shakeTimer = 0;
    return mesh;
  }

  // The victor turns back into its chess piece on its new square
  revertWarrior(oldMesh, pieceType, color) {
    const mesh = this.createBoardPiece(color, pieceType, false);
    mesh.position.copy(oldMesh.position).setY(0.03);
    this.disposeMover(oldMesh);
    this.vfxGroup.add(mesh);
    return mesh;
  }

  // Sculpted marble Staunton piece for the board (warriors only appear for capture fights).
  createBoardPiece(color, type, hiddenQueen = false) {
    const piece = createChessPiece(type, color, this.matLib, { hiddenQueen: Boolean(hiddenQueen) });
    const ud = piece.userData;
    ud.sculpted = true;
    ud.idlePhase = Math.random() * Math.PI * 2;
    ud.haloBaseY = ud.hqHalo ? ud.hqHalo.position.y : 0;
    // Each army faces the other across the board (knight muzzles point along local +Z)
    ud.baseYaw = color === 'white' ? Math.PI : 0;
    piece.rotation.y = ud.baseYaw;
    for (const m of ud.fadeMaterials || []) {
      m.transparent = false;
      m.opacity = 1;
    }
    this.applyPieceThemeTo(piece, color);
    enableReflection(piece);
    addContactShadow(piece, { sx: type === 'pawn' ? 0.6 : 0.72, opacity: 0.5 });
    return piece;
  }

  // Piece themes restain the marble (ivory/amethyst, jade/cinnabar, ice/smoke) and swap the
  // accent metal, keeping the real stone texture underneath.
  applyPieceThemeTo(piece, color) {
    const theme = SCULPT_THEMES[this.pieceThemeId] || SCULPT_THEMES.royal;
    const spec = theme[color];
    for (const m of piece.userData.fadeMaterials || []) {
      const role = m.userData?.role || (m.metalness >= 0.9 ? 'accent' : m.clearcoat !== undefined ? 'body' : 'other');
      if (role === 'accent') {
        m.color.setHex(theme.accent);
      } else if (role === 'body' || role === 'cloak') {
        const src = spec.fromWhite ? this.matLib.whiteMarble : (color === 'white' ? this.matLib.whiteMarble : this.matLib.blackMarble);
        for (const key of ['map', 'normalMap', 'roughnessMap']) {
          if (src[key]) m[key] = src[key];
        }
        m.color.setHex(spec.tint);
        m.needsUpdate = true;
      }
    }
  }

  // Lift, carry and set down like a hand moving a real piece: the top leads at the start and
  // lags at the end; knights vault in a high arc.
  poseSculptedMove(mesh, fromW, toW, moveP, type, state) {
    const dx = toW.x - fromW.x;
    const dz = toW.z - fromW.z;
    const dist = Math.hypot(dx, dz) || 1;
    const t = easeInOutQuad(Math.max(0, Math.min(1, moveP)));
    mesh.position.x = fromW.x + dx * t;
    mesh.position.z = fromW.z + dz * t;
    const arcH = type === 'knight'
      ? 0.95
      : (type === 'rook' || type === 'pawn' ? 0.2 : 0.28) * Math.min(1.4, 0.7 + dist * 0.12);
    const airborne = moveP > 0 && moveP < 1;
    mesh.position.y = 0.03 + (airborne ? Math.sin(t * Math.PI) * arcH : 0);

    const lean = airborne
      ? (type === 'knight' ? 0.32 * Math.cos(t * Math.PI) : 0.11 * Math.sin(t * Math.PI * 2))
      : 0;
    const yaw = mesh.userData.baseYaw ?? 0;
    this._tmpQ = this._tmpQ || new THREE.Quaternion();
    this._tmpAxis = this._tmpAxis || new THREE.Vector3();
    mesh.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
    if (lean !== 0) {
      this._tmpAxis.set(dz / dist, 0, -dx / dist);
      this._tmpQ.setFromAxisAngle(this._tmpAxis, lean);
      mesh.quaternion.premultiply(this._tmpQ);
    }

    if (moveP >= 1 && !state.landed) {
      state.landed = true;
      this.dust.emit(toW.x, 0.04, toW.z, type === 'knight' ? 10 : 5, { spread: 0.32, speed: 0.5, size: 0.22, life: 0.5 });
      if (type === 'knight' || type === 'rook') {
        this.shakeIntensity = type === 'knight' ? 0.03 : 0.018;
        this.shakeTimer = 0.1;
      }
    }
  }

  disposeMover(mesh) {
    if (!mesh) return;
    this.vfxGroup.remove(mesh);
    if (mesh.userData?.sculpted) this.deferDispose(() => disposeChessPiece(mesh));
  }

  // compileAsync polls every material in the scene until its shader is ready; freeing one
  // mid-compile crashes the poll, so GPU disposals wait for the background warm-up to finish
  deferDispose(fn) {
    if (this._prewarming) (this._pendingDisposals ||= []).push(fn);
    else fn();
  }

  setStandeeOpacity(mesh, opacity) {
    const mats = mesh?.userData?.fadeMaterials;
    if (!mats) return;
    const clamped = Math.max(0, Math.min(1, opacity));
    const sculpted = mesh.userData.sculpted;
    const blob = mesh.userData.contactShadow;
    if (blob) blob.material.opacity = blob.userData.baseOpacity * clamped;
    for (const m of mats) {
      m.opacity = clamped;
      if (sculpted) {
        // Solid marble renders opaque (correct sorting & shadows) until it starts to fade
        const wantTransparent = clamped < 0.999;
        if (m.transparent !== wantTransparent) {
          m.transparent = wantTransparent;
          m.needsUpdate = true;
        }
      }
    }
  }

  deformWarriorMesh(mesh, mode, phase, dirSign = 1, strength = 1.0) {
    const { cardMesh, basePositions, cloakMesh, cloakBasePositions, cardW, cardH } = mesh.userData || {};
    if (!cardMesh || !basePositions) return;

    const posAttr = cardMesh.geometry.attributes.position;
    const arr = posAttr.array;
    const halfW = cardW * 0.5;
    const halfH = cardH * 0.5;

    for (let i = 0; i < arr.length; i += 3) {
      const bx = basePositions[i];
      const by = basePositions[i + 1];
      const bz = basePositions[i + 2];

      const yNorm = (by + halfH) / cardH; // 0 = feet, 1 = head
      const xNorm = bx / halfW;           // -1 = left, +1 = right

      let dx = 0;
      let dy = 0;
      let dz = 0;

      if (mode === 'idle') {
        const breath = Math.sin(phase) * 0.014;
        if (yNorm > 0.42 && yNorm < 0.85) {
          dy += breath * (yNorm - 0.42);
          dx += Math.sign(bx) * breath * 0.38;
        }
        if (Math.abs(xNorm) > 0.55 && yNorm < 0.65) {
          dz += Math.sin(phase * 1.3 + xNorm * 2.0) * 0.018 * (0.7 - yNorm);
        }
      } else if (mode === 'march' || mode === 'stomp') {
        const amp = mode === 'stomp' ? 0.08 : 0.068;
        if (yNorm < 0.38) {
          const legWeight = 1.0 - yNorm / 0.38;
          const sideSign = xNorm >= 0 ? 1 : -1;
          const stepLift = Math.max(0, Math.sin(phase + (sideSign > 0 ? 0 : Math.PI)));
          dy += stepLift * amp * 0.92 * legWeight;
          dx += Math.sin(phase) * sideSign * amp * 0.72 * legWeight;
          dz += Math.cos(phase) * sideSign * 0.048 * legWeight;
        }
        if (yNorm > 0.32) {
          const upper = (yNorm - 0.32) / 0.68;
          dx += dirSign * upper * 0.12 * strength;
          dz += Math.sin(phase) * xNorm * 0.048 * upper;
          if (mode === 'stomp') {
            dy -= Math.abs(Math.cos(phase)) * 0.036 * upper;
          }
        }
      } else if (mode === 'gallop') {
        const gallopWave = Math.sin(phase - xNorm * dirSign * 2.3);
        if (yNorm < 0.48) {
          const legW = 1.0 - yNorm / 0.48;
          dy += Math.max(0, gallopWave) * 0.095 * legW;
          dx += Math.cos(phase - xNorm * 1.6) * 0.065 * legW;
        }
        const upper = Math.max(0, yNorm - 0.3);
        dx += dirSign * upper * 0.14 * strength;
        dz += Math.sin(phase * 0.5) * xNorm * 0.04;
      } else if (mode === 'glide') {
        const cloakW = 1.0 - yNorm;
        dx -= dirSign * cloakW * cloakW * 0.16 * strength;
        dz += Math.sin(phase * 1.8 + yNorm * 4.0) * 0.045 * cloakW;
        dy += Math.sin(phase * 1.2) * 0.02;
      } else if (mode === 'guard') {
        // Low wide martial crouch bracing knees and twisting shoulder into shield
        const s = Math.max(0, Math.min(1.4, strength));
        if (yNorm < 0.35) {
          const legW = 1.0 - yNorm / 0.35;
          dx += Math.sign(xNorm) * 0.065 * legW * s;
        }
        dy -= Math.sin(yNorm * Math.PI * 0.7) * 0.09 * s;
        if (yNorm > 0.30) {
          const upper = (yNorm - 0.30) / 0.70;
          dx += dirSign * upper * 0.08 * s;
          dz -= xNorm * dirSign * upper * 0.09 * s;
        }
      } else if (mode === 'swing') {
        // Full torso hip twist & explosive forward shoulder whip follow-through
        if (yNorm < 0.35) {
          const legW = 1.0 - yNorm / 0.35;
          dx += Math.sign(xNorm) * dirSign * 0.06 * legW * strength;
        }
        if (yNorm > 0.25) {
          const upper = (yNorm - 0.25) / 0.75;
          dx += dirSign * upper * upper * 0.27 * strength;
          dz += xNorm * dirSign * upper * 0.16 * strength;
          dy += Math.sin(upper * Math.PI) * 0.032 * Math.abs(strength);
        }
      } else if (mode === 'hit' || mode === 'stagger') {
        // Violent chest snap back + buckling knees on heavy strike
        const isStagger = mode === 'stagger';
        if (yNorm < 0.36) {
          const legW = 1.0 - yNorm / 0.36;
          dy -= Math.abs(Math.sin(phase * 1.5)) * (isStagger ? 0.09 : 0.04) * legW * strength;
        }
        const upper = Math.max(0, yNorm - 0.18);
        dx -= dirSign * Math.sin(upper * Math.PI * 0.72) * (isStagger ? 0.28 : 0.22) * strength;
        dz += xNorm * (isStagger ? 0.12 : 0.08) * strength;
      } else if (mode === 'collapse') {
        // Crumple bend as defeated warrior hits the stone floor
        const upper = Math.max(0, yNorm - 0.15);
        dy -= upper * 0.14 * strength;
        dx -= dirSign * upper * upper * 0.18 * strength;
        dz += Math.sin(yNorm * 4.0) * 0.05 * strength;
      }

      arr[i] = bx + dx;
      arr[i + 1] = by + dy;
      arr[i + 2] = bz + dz;
    }
    posAttr.needsUpdate = true;

    // Animate 3D flowing cape behind the warrior
    if (cloakMesh && cloakBasePositions) {
      const cAttr = cloakMesh.geometry.attributes.position;
      const cArr = cAttr.array;
      const cloakH = cardH * 0.72;
      const halfCH = cloakH * 0.5;
      const flutterSpeed = mode === 'idle' ? 1.8 : 4.2;
      const flutterAmp = mode === 'idle' ? 0.025 : mode === 'collapse' ? 0.015 : 0.085 * Math.min(1.5, Math.abs(strength));
      for (let i = 0; i < cArr.length; i += 3) {
        const bx = cloakBasePositions[i];
        const by = cloakBasePositions[i + 1];
        const bz = cloakBasePositions[i + 2];
        const hang = 1.0 - (by + halfCH) / cloakH; // 0 = collar, 1 = bottom hem
        const billow = mode === 'hit' || mode === 'stagger' ? 0.22 : mode === 'swing' ? -0.26 : -0.18;
        cArr[i] = bx + dirSign * hang * hang * billow * strength + Math.sin(phase * flutterSpeed + hang * 3.2) * flutterAmp * hang * 0.5;
        cArr[i + 1] = by - hang * 0.02 * Math.abs(strength);
        cArr[i + 2] = bz - hang * 0.10 + Math.cos(phase * flutterSpeed + bx * 5.0) * flutterAmp * hang;
      }
      cAttr.needsUpdate = true;
    }
  }

  orientStandeeTowardCamera(mesh) {
    const bb = mesh.userData.billboardGroup;
    if (!bb) return;
    const dx = this.camera.position.x - mesh.position.x;
    const dz = this.camera.position.z - mesh.position.z;
    bb.rotation.y = Math.atan2(dx, dz);
  }

  orientStandeeForCombat(mesh, opponentPos, turnWeight = 0.46) {
    const bb = mesh?.userData?.billboardGroup;
    if (!bb) return;
    const camAng = Math.atan2(this.camera.position.x - mesh.position.x, this.camera.position.z - mesh.position.z);
    if (!opponentPos) {
      bb.rotation.y = camAng;
      return;
    }
    const oppAng = Math.atan2(opponentPos.x - mesh.position.x, opponentPos.z - mesh.position.z);
    let diff = oppAng - camAng;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const clampedDiff = Math.max(-0.56, Math.min(0.56, diff));
    bb.rotation.y = camAng + clampedDiff * turnWeight;
  }

  getIdealCameraPosition(preset = this.cameraPreset) {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const zSign = this.flipped ? -1 : 1;
    const base = preset === 'top'
      ? new THREE.Vector3(0, 12.6, 1.15 * zSign)
      : new THREE.Vector3(0, 7.5, 9.6 * zSign);
    const pos = base.multiplyScalar(this.computeBoardFitScale(base, w / h));
    // Never leave the throne hall (walls at |z| = 21, ceiling at y = 16): on extreme aspect
    // ratios accept a slight crop of the frame instead of filming through the masonry.
    const k = Math.min(1, CAMERA_MAX_Z / Math.max(1e-3, Math.abs(pos.z)), CAMERA_MAX_Y / Math.max(1e-3, pos.y));
    return pos.multiplyScalar(k);
  }

  // Pull the camera back along its view ray until the whole board frame, coordinate labels and
  // the tallest corner warriors project inside the viewport (portrait phones crop otherwise).
  computeBoardFitScale(basePos, aspect) {
    const probe = new THREE.PerspectiveCamera(this.baseFov, aspect, 0.1, 80);
    const target = new THREE.Vector3(0, 0.2, 0);
    const edge = 4.75;
    const pieceEdge = 3.5;
    const points = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        points.push(new THREE.Vector3(sx * edge, 0, sz * edge));
        points.push(new THREE.Vector3(sx * pieceEdge, 1.55, sz * pieceEdge));
      }
    }
    // Leave breathing room around the board so the hall (torches, banners, throne) frames it
    // and the floating HUD panels don't sit on the corner squares.
    const margin = aspect >= 0.95 ? 0.84 : 0.94;
    const fits = (scale) => {
      probe.position.copy(basePos).multiplyScalar(scale);
      probe.lookAt(target);
      probe.updateMatrixWorld(true);
      return points.every((pt) => {
        const ndc = pt.clone().project(probe);
        return Math.abs(ndc.x) <= margin && Math.abs(ndc.y) <= margin;
      });
    };
    let scale = 1.0;
    while (scale < 2.6 && !fits(scale)) scale += 0.02;
    return scale;
  }

  playIntroSwoop() {
    const targetCam = this.getIdealCameraPosition('battle');
    const startCam = targetCam.clone().multiplyScalar(1.32);
    startCam.y = 3.8;
    startCam.x = (this.flipped ? -1 : 1) * 4.2;
    this.camera.position.copy(startCam);
    this.cameraTween = {
      from: startCam,
      to: targetCam,
      elapsed: 0,
      duration: 1.05,
    };
  }

  setTheme(themeId) {
    if (!THEME_PALETTES[themeId]) return;
    this.themeId = themeId;
    this.applyBoardTheme();
  }

  setFlipped(flipped) {
    this.flipped = flipped;
    this.buildCoordLabels();
    this.applyCameraPreset(this.cameraPreset, false);
  }

  applyCameraPreset(preset, immediate = false) {
    this.cameraPreset = preset;
    const targetPos = this.getIdealCameraPosition(preset);

    if (immediate) {
      this.camera.position.copy(targetPos);
      this.controls.update();
      return;
    }
    this.cameraTween = {
      from: this.camera.position.clone(),
      to: targetPos,
      elapsed: 0,
      duration: 0.55,
    };
  }

  sqToWorld(r, c) {
    return { x: c - 3.5, z: r - 3.5 };
  }

  computePixelRatio(w, h) {
    const dpr = window.devicePixelRatio || 1;
    const budgetCap = Math.sqrt(RENDER_PIXEL_BUDGET / Math.max(1, w * h));
    const base = Math.min(dpr, 2, budgetCap);
    return THREE.MathUtils.clamp(base * this.perf.resScale, 0.5, 2);
  }

  applyRenderResolution(w = this.container.clientWidth, h = this.container.clientHeight) {
    w = Math.max(1, w);
    h = Math.max(1, h);
    this.renderer.setPixelRatio(this.computePixelRatio(w, h));
    this.renderer.setSize(w, h);
    // The cinematic (fight-only) pipeline renders its scene buffer a little below screen
    // resolution and upscales in the final pass: grain, motion and bloom hide it completely.
    this.composer.setPixelRatio(this.renderer.getPixelRatio() * DUEL_RES_SCALE);
    this.composer.setSize(w, h);
    if (this.boardReflection) {
      const cfg = PERF_LEVELS[this.perf.level];
      this.boardReflection.enabled = cfg.reflection > 0;
      this.boardReflection.scale = cfg.reflection || 0.5;
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.boardReflection.setResolution(size.x, size.y);
    }
  }

  // Adaptive quality: averages real frame times over 1.5 s windows. Two slow windows in a row
  // step quality down one level; a long run of fast windows steps it back up, but never above a
  // level that has already proven too slow on this machine (so it doesn't oscillate).
  updatePerfGovernor(rawMs) {
    const p = this.perf;
    if (document.hidden || rawMs > 250) {
      // tab switch or shader-compile hitch: not representative
      p.accMs = 0;
      p.frames = 0;
      return;
    }
    if (p.warmupMs > 0) {
      p.warmupMs -= rawMs;
      return;
    }
    p.accMs += rawMs;
    p.frames += 1;
    if (p.accMs < 1500) return;
    const avg = p.accMs / p.frames;
    p.accMs = 0;
    p.frames = 0;
    if (avg > PERF_SLOW_MS) {
      p.goodWindows = 0;
      p.badWindows += 1;
      if (p.badWindows >= 2 && p.level < PERF_LEVELS.length - 1) {
        p.badWindows = 0;
        p.ceiling = Math.max(p.ceiling, p.level + 1);
        this.setPerfLevel(p.level + 1);
      }
    } else if (avg < PERF_FAST_MS) {
      p.badWindows = 0;
      p.goodWindows += 1;
      if (p.goodWindows >= 6 && p.level > p.ceiling) {
        p.goodWindows = 0;
        this.setPerfLevel(p.level - 1);
      }
    } else {
      p.badWindows = 0;
      p.goodWindows = 0;
    }
  }

  setPerfLevel(level) {
    // Re-allocating render targets mid-fight would itself stutter: apply once the fight ends.
    if (this.activeAnim) {
      this._pendingPerfLevel = level;
      return;
    }
    this._pendingPerfLevel = null;
    const p = this.perf;
    p.level = level;
    const cfg = PERF_LEVELS[level];
    p.resScale = cfg.resScale * (this.isLowPower ? 0.85 : 1);
    document.body.classList.toggle('perf-lite', cfg.noBlur);
    const key = this.keyLight;
    if (key.shadow.mapSize.x !== cfg.shadowSize) {
      key.shadow.mapSize.set(cfg.shadowSize, cfg.shadowSize);
      key.shadow.map?.dispose();
      key.shadow.map = null;
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (this.hall?.setTorchLights) this.hall.setTorchLights(cfg.torchLights);
    this.hall?.setAtmosphere?.({ godRays: cfg.godRays, ao: cfg.ao });
    this.applyRenderResolution();
    p.warmupMs = 600; // let the new resolution settle before judging it
  }

  handleResize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Portrait screens get a wider lens so the camera can frame the board without backing out
    // through the hall wall
    this.baseFov = fovForAspect(aspect);
    if (!this.activeAnim) {
      this.camera.fov = this.baseFov;
    }
    this.camera.updateProjectionMatrix();
    this.applyRenderResolution(w, h);
    if (!this.activeAnim && !this.cameraTween) {
      this.camera.position.copy(this.getIdealCameraPosition(this.cameraPreset));
      this.controls.update();
    }
  }

  bindPointerEvents() {
    const dom = this.renderer.domElement;
    this.dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.35);
    this.dragIntersect = new THREE.Vector3();
    this.dragCandidate = null;
    this.dragActive = null;

    this.dragHoverRing = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.45, 28),
      new THREE.MeshBasicMaterial({ color: 0xf1c40f, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false })
    );
    this.dragHoverRing.rotation.x = -Math.PI / 2;
    this.dragHoverRing.visible = false;
    this.scene.add(this.dragHoverRing);

    const endDragToSquare = (e) => {
      if (!this.dragActive) return;
      const { fromSq, mesh } = this.dragActive;
      const origW = this.sqToWorld(fromSq.row, fromSq.col);
      this.dragActive = null;
      this.dragCandidate = null;
      this.dragHoverRing.visible = false;
      if (mesh) {
        mesh.position.set(origW.x, 0.03, origW.z);
        mesh.scale.set(1, 1, 1);
      }
      dom.style.cursor = 'default';
      if (e.pointerId !== undefined && dom.hasPointerCapture?.(e.pointerId)) {
        try { dom.releasePointerCapture(e.pointerId); } catch (_) {}
      }

      // Drops resolve against the board surface only: a piece standing in front of the target
      // square must not swallow the drop.
      let dropSq = this.raycastSquare(e, { tilesOnly: true });
      if (!dropSq && mesh) {
        const rect = dom.getBoundingClientRect();
        this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.pointer, this.camera);
        if (this.raycaster.ray.intersectPlane(this.dragPlane, this.dragIntersect)) {
          const col = Math.round(this.dragIntersect.x + 3.5);
          const row = Math.round(this.dragIntersect.z + 3.5);
          if (row >= 0 && row < 8 && col >= 0 && col < 8) dropSq = { row, col };
        }
      }
      if (dropSq && this.callbacks.onDragDrop) {
        this.callbacks.onDragDrop(fromSq, dropSq);
      }
    };

    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.dragCandidate = this.raycastSquare(e);
      this.dragActive = null;
    });

    dom.addEventListener('pointermove', (e) => {
      if (this.dragCandidate && !this.dragActive && this.pointerDownPos) {
        const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
        if (dist > 7 && this.callbacks.canDragSquare?.(this.dragCandidate.row, this.dragCandidate.col)) {
          const key = `${this.dragCandidate.row},${this.dragCandidate.col}`;
          const mesh = this.pieceMeshes.get(key);
          if (mesh) {
            this.dragActive = { fromSq: this.dragCandidate, mesh };
            if (e.pointerId !== undefined && dom.setPointerCapture) {
              try { dom.setPointerCapture(e.pointerId); } catch (_) {}
            }
            if (this.callbacks.onDragStart) {
              this.callbacks.onDragStart(this.dragCandidate.row, this.dragCandidate.col);
            }
          }
        }
      }

      if (this.dragActive) {
        const rect = dom.getBoundingClientRect();
        this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.pointer, this.camera);
        if (this.raycaster.ray.intersectPlane(this.dragPlane, this.dragIntersect)) {
          const cx = Math.max(-3.85, Math.min(3.85, this.dragIntersect.x));
          const cz = Math.max(-3.85, Math.min(3.85, this.dragIntersect.z));
          this.dragActive.mesh.position.set(cx, 0.34, cz);
          this.dragActive.mesh.scale.set(1.09, 1.09, 1.09);
          this.orientStandeeTowardCamera(this.dragActive.mesh);

          const col = Math.round(cx + 3.5);
          const row = Math.round(cz + 3.5);
          if (row >= 0 && row < 8 && col >= 0 && col < 8) {
            const hoverW = this.sqToWorld(row, col);
            this.dragHoverRing.position.set(hoverW.x, 0.044, hoverW.z);
            this.dragHoverRing.visible = true;
          } else {
            this.dragHoverRing.visible = false;
          }
        }
        dom.style.cursor = 'grabbing';
        return;
      }

      const sq = this.raycastSquare(e);
      if (this.callbacks.onSquareHover) this.callbacks.onSquareHover(sq);
      const canGrab = sq && this.callbacks.canDragSquare?.(sq.row, sq.col);
      dom.style.cursor = canGrab ? 'grab' : sq ? 'pointer' : 'default';
    });

    dom.addEventListener('pointerup', (e) => {
      if (this.dragActive) {
        this.pointerDownPos = null;
        endDragToSquare(e);
        return;
      }
      this.dragCandidate = null;
      if (!this.pointerDownPos) return;
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      this.pointerDownPos = null;
      if (dist > 8) return;
      const sq = this.raycastSquare(e);
      if (sq && this.callbacks.onSquareClick) {
        this.callbacks.onSquareClick(sq.row, sq.col);
      }
    });

    dom.addEventListener('pointercancel', (e) => {
      this.pointerDownPos = null;
      endDragToSquare(e);
      this.dragCandidate = null;
    });
  }

  raycastSquare(e, { tilesOnly = false } = {}) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    // Sculpted pieces stand tall enough to hide the square behind them: a click on a piece's
    // head means that piece, so pieces are tested before the tiles.
    const pieceHits = tilesOnly ? [] : this.raycaster.intersectObjects(this.pieceGroup.children, true);
    for (const hit of pieceHits) {
      let o = hit.object;
      while (o && !o.userData?.sq && o.parent !== this.pieceGroup) o = o.parent;
      if (o?.userData?.sq && o.visible) return { ...o.userData.sq };
    }

    const hits = this.raycaster.intersectObjects(this.tileMeshes, false);
    if (hits.length > 0) return hits[0].object.userData;
    return null;
  }

  syncBoardPieces(grid, hiddenKeys = new Set()) {
    this.dragActive = null;
    this.shadowHoldFrames = Math.max(this.shadowHoldFrames || 0, 45);
    this.dragCandidate = null;
    if (this.dragHoverRing) this.dragHoverRing.visible = false;
    while (this.pieceGroup.children.length > 0) {
      const old = this.pieceGroup.children[0];
      this.pieceGroup.remove(old);
      if (old.userData?.sculpted) this.deferDispose(() => disposeChessPiece(old));
    }
    this.pieceMeshes.clear();

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const key = `${r},${c}`;
        if (hiddenKeys.has(key)) continue;
        const p = grid[r][c];
        if (!p) continue;
        const mesh = this.createBoardPiece(p.color, p.display_type, p.show_hq_badge);
        const pos = this.sqToWorld(r, c);
        mesh.position.set(pos.x, 0.03, pos.z);
        mesh.userData.sq = { row: r, col: c };
        this.pieceGroup.add(mesh);
        this.pieceMeshes.set(key, mesh);
      }
    }
  }

  setCandidateHover(sq) {
    if (this.hqCandidateRank < 0 || !sq || sq.row !== this.hqCandidateRank) {
      this.hqHoverCol = -1;
      return;
    }
    this.hqHoverCol = sq.col;
  }

  syncHighlights(game, selectedSq) {
    while (this.highlightGroup.children.length > 0) {
      this.highlightGroup.remove(this.highlightGroup.children[0]);
    }
    this.hqPulseMeshes = [];
    this.targetPulseMeshes = [];
    this.hqCandidateRank = -1;
    this.selectedSqKey = selectedSq ? `${selectedSq[0]},${selectedSq[1]}` : null;
    if (!game) return;

    const addSquareOverlay = (r, c, colorHex, opacity = 0.42) => {
      const pos = this.sqToWorld(r, c);
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(0.92, 0.92),
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity, depthWrite: false })
      );
      m.rotation.x = -Math.PI / 2;
      m.position.set(pos.x, 0.036, pos.z);
      this.highlightGroup.add(m);
    };

    const addRing = (r, c, innerR, outerR, colorHex, opacity = 0.9) => {
      const pos = this.sqToWorld(r, c);
      const m = new THREE.Mesh(
        new THREE.RingGeometry(innerR, outerR, 28),
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false })
      );
      m.rotation.x = -Math.PI / 2;
      m.position.set(pos.x, 0.04, pos.z);
      this.highlightGroup.add(m);
      return m;
    };

    const addBeacon = (r, c, colorHex = 0xffd700) => {
      const pos = this.sqToWorld(r, c);
      const cyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.36, 0.43, 0.46, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      cyl.position.set(pos.x, 0.27, pos.z);
      this.highlightGroup.add(cyl);
      return cyl;
    };

    if (game.state === 'SELECT_WHITE_HQ' || game.state === 'SELECT_BLACK_HQ') {
      const rank = game.state === 'SELECT_WHITE_HQ' ? 6 : 1;
      this.hqCandidateRank = rank;
      for (let c = 0; c < 8; c++) {
        addSquareOverlay(rank, c, 0xf59e0b, 0.42);
        const ring = addRing(rank, c, 0.34, 0.46, 0xffdf4d, 0.98);
        const beacon = addBeacon(rank, c, 0xffd700);
        this.hqPulseMeshes.push(ring, beacon);
      }
      return;
    }

    // Highlight player's active secret Hidden Queen pawn with a golden under-aura
    if (game.grid) {
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const cell = game.grid[r]?.[c];
          if (cell && cell.show_hq_badge) {
            addSquareOverlay(r, c, 0xf1c40f, 0.22);
            const aura = addRing(r, c, 0.33, 0.42, 0xffd700, 0.85);
            this.hqPulseMeshes.push(aura);
          }
        }
      }
    }

    if (game.last_move_squares) {
      for (const [r, c] of game.last_move_squares) {
        addSquareOverlay(r, c, 0xd6af48, 0.28);
      }
    }

    if (game.king_in_check_sq) {
      const [kr, kc] = game.king_in_check_sq;
      addSquareOverlay(kr, kc, 0xe74c3c, 0.55);
      const checkRing = addRing(kr, kc, 0.38, 0.48, 0xff4433, 0.95);
      this.hqPulseMeshes.push(checkRing);
    }

    if (selectedSq && game.state === 'PLAYING') {
      const [sr, sc] = selectedSq;
      addSquareOverlay(sr, sc, 0xf7dc5a, 0.40);
      addRing(sr, sc, 0.38, 0.45, 0xffe066, 0.95);

      const seen = new Set();
      for (const m of game.legal_moves) {
        if (m.from_sq[0] !== sr || m.from_sq[1] !== sc) continue;
        const key = `${m.to_sq[0]},${m.to_sq[1]}`;
        if (seen.has(key)) continue;
        seen.add(key);

        if (m.is_capture) {
          this.targetPulseMeshes.push(addRing(m.to_sq[0], m.to_sq[1], 0.36, 0.45, 0xe74c3c, 0.92));
        } else if (m.reveals_hidden_queen) {
          this.targetPulseMeshes.push(addRing(m.to_sq[0], m.to_sq[1], 0.0, 0.22, 0xf1c40f, 0.92));
          this.targetPulseMeshes.push(addRing(m.to_sq[0], m.to_sq[1], 0.27, 0.34, 0xffd700, 0.68));
        } else {
          this.targetPulseMeshes.push(addRing(m.to_sq[0], m.to_sq[1], 0.0, 0.16, 0x2ecc71, 0.88));
        }
      }
    }
  }

  computeRevealCamera(toW) {
    const toCam = this.camera.position.clone().sub(new THREE.Vector3(toW.x, 0, toW.z));
    toCam.y = 0;
    if (toCam.lengthSq() < 0.01) toCam.set(0, 0, 1);
    toCam.normalize();
    const baseAngle = Math.atan2(toCam.z, toCam.x);
    const duelTarget = new THREE.Vector3(toW.x, 0.65, toW.z);
    const duelCamPos = new THREE.Vector3(toW.x + toCam.x * 3.1, 2.25, toW.z + toCam.z * 3.1);
    return { baseAngle, radius: 3.1, duelTarget, duelCamPos };
  }

  computeCheckKingCamera(kingW, fromW, savedCamPos, savedTarget) {
    const viewDir = savedCamPos.clone().sub(savedTarget).normalize();
    if (viewDir.y > 0.85) {
      viewDir.z += this.flipped ? -0.45 : 0.45;
      viewDir.y = 0.65;
      viewDir.normalize();
    }
    const target = new THREE.Vector3(kingW.x, 0.58, kingW.z);
    const camPos = target.clone().add(viewDir.multiplyScalar(4.0));
    return { target, camPos, kingW, fromW };
  }

  selectCameraProfile(ev, fromW, toW, capW, checkKingW, savedCamPos, savedTarget) {
    if (ev.reveals_hidden_queen || ev.promotion_choice) return 'ascension_spiral';
    if (ev.is_castling) return 'castle_panorama';
    if (ev.is_check && checkKingW) return 'check_whip';
    const t = ev.attacker_start_type;
    if (t === 'pawn') return 'pawn_stride';
    if (t === 'knight') return 'knight_leap';
    if (t === 'bishop') return 'diagonal_orbit';
    if (t === 'rook') return 'heavy_dolly';
    if (t === 'queen') return 'royal_crane';
    return 'regal_steady';
  }

  startMoveAnimation(ev, gridAfter, onImpact, onComplete) {
    const hidden = new Set([`${ev.to_sq[0]},${ev.to_sq[1]}`]);
    if (ev.is_castling && ev.rook_to_sq) {
      hidden.add(`${ev.rook_to_sq[0]},${ev.rook_to_sq[1]}`);
    }
    if (ev.is_checkmate && ev.check_king_sq) {
      hidden.add(`${ev.check_king_sq[0]},${ev.check_king_sq[1]}`);
    }
    this.syncBoardPieces(gridAfter, hidden);

    const fromW = this.sqToWorld(ev.from_sq[0], ev.from_sq[1]);
    const toW = this.sqToWorld(ev.to_sq[0], ev.to_sq[1]);
    const capW = ev.captured_sq ? this.sqToWorld(ev.captured_sq[0], ev.captured_sq[1]) : toW;
    const checkKingW = ev.check_king_sq ? this.sqToWorld(ev.check_king_sq[0], ev.check_king_sq[1]) : null;

    // Captures and mates are fought by statue warriors (warriors.js / warriorduel.js)
    const fight = Boolean(ev.is_capture || (ev.is_checkmate && checkKingW));
    const fighter = (color, type) => (fight ? this.createWarriorPiece(color, type) : this.createBoardPiece(color, type, false));
    const attackerMesh = fighter(ev.attacker_color, ev.attacker_start_type);
    attackerMesh.position.set(fromW.x, 0.03, fromW.z);
    this.orientStandeeTowardCamera(attackerMesh);
    this.vfxGroup.add(attackerMesh);

    const dx = toW.x - fromW.x;
    const dz = toW.z - fromW.z;

    let defenderMesh = null;
    if (ev.is_capture && ev.captured_color && ev.captured_type) {
      defenderMesh = fighter(ev.captured_color, ev.captured_type);
      defenderMesh.position.set(capW.x, 0.03, capW.z);
      this.orientStandeeTowardCamera(defenderMesh);
      this.vfxGroup.add(defenderMesh);
    }

    let checkKingMesh = null;
    if (ev.is_checkmate && checkKingW) {
      const kingColor = ev.attacker_color === 'white' ? 'black' : 'white';
      checkKingMesh = fighter(kingColor, 'king');
      checkKingMesh.position.set(checkKingW.x, 0.03, checkKingW.z);
      this.orientStandeeTowardCamera(checkKingMesh);
      this.vfxGroup.add(checkKingMesh);
    }

    let rookMesh = null;
    let rookFromW = null;
    let rookToW = null;
    if (ev.is_castling && ev.rook_from_sq && ev.rook_to_sq) {
      rookFromW = this.sqToWorld(ev.rook_from_sq[0], ev.rook_from_sq[1]);
      rookToW = this.sqToWorld(ev.rook_to_sq[0], ev.rook_to_sq[1]);
      rookMesh = this.createBoardPiece(ev.attacker_color, 'rook', false);
      rookMesh.position.set(rookFromW.x, 0.03, rookFromW.z);
      this.orientStandeeTowardCamera(rookMesh);
      this.vfxGroup.add(rookMesh);
    }

    const isReveal = ev.reveals_hidden_queen;
    const isKnight = !isReveal && ev.attacker_start_type === 'knight';
    const isEnPassant = Boolean(ev.is_en_passant);
    const isCheckmate = Boolean(ev.is_checkmate && checkKingW);
    const dist = Math.hypot(dx, dz);
    const savedCamPos = this.camera.position.clone();
    const savedTarget = this.controls.target.clone();
    this.cameraTween = null;
    this.controls.enabled = false;

    const cameraProfile = this.selectCameraProfile(ev, fromW, toW, capW, checkKingW, savedCamPos, savedTarget);
    let duration = dist >= 3.2 ? 1.05 : 0.85;
    let revealCam = null;
    let checkCam = checkKingW ? this.computeCheckKingCamera(checkKingW, toW, savedCamPos, savedTarget) : null;
    let duel = null;

    if (ev.is_capture || isCheckmate) {
      const kingColor = ev.attacker_color === 'white' ? 'black' : 'white';
      const regicide = ev.captured_type === 'king';
      const engagements = [];
      if (defenderMesh) {
        engagements.push({
          mesh: defenderMesh,
          center: capW,
          color: ev.captured_color,
          // On the way to a mating blow the blocker is cut down fast, without a full exchange
          style: isCheckmate
            ? (isKnight ? 'charge' : 'thrust')
            : styleForAttacker(ev.attacker_start_type, { reveal: isReveal }),
          royal: regicide,
        });
      }
      if (isCheckmate) {
        engagements.push({
          mesh: checkKingMesh,
          center: checkKingW,
          color: kingColor,
          style: styleForAttacker(ev.attacker_start_type, { reveal: isReveal }),
          royal: true,
        });
      }
      const finalType = isReveal ? 'queen' : (ev.promotion_choice || ev.attacker_start_type);
      duel = new WarriorDuelDirector(this, {
        attackerMesh,
        attackerType: ev.attacker_start_type,
        signature: isReveal ? 'reveal' : ev.attacker_start_type,
        startW: fromW,
        finalW: toW,
        engagements,
        morphTo: isReveal ? 'queen' : (ev.promotion_choice || null),
        morph: (old, type) => this.morphWarrior(old, type, ev.attacker_color, isReveal),
        revert: (old) => this.revertWarrior(old, finalType, ev.attacker_color),
        onImpact,
        savedCamPos,
        savedTarget,
      });
      if (this.duelVignette) this.duelVignette.classList.add('active');
    } else if (isReveal || ev.promotion_choice) {
      duration = 1.3;
      revealCam = this.computeRevealCamera(toW);
      if (this.duelVignette) this.duelVignette.classList.add('active');
    } else if (ev.is_check && checkKingW) {
      duration = 1.5;
    } else if (isKnight || ev.is_castling) {
      duration = 1.2;
    }

    this.activeAnim = {
      ev,
      fromW,
      toW,
      capW,
      checkKingW,
      dx,
      dz,
      attackerMesh,
      defenderMesh,
      checkKingMesh,
      rookMesh,
      rookFromW,
      rookToW,
      isCapture: ev.is_capture,
      isEnPassant,
      isReveal,
      isKnight,
      isBishop: !isReveal && ev.attacker_start_type === 'bishop',
      isRook: !isReveal && ev.attacker_start_type === 'rook',
      isQueen: !isReveal && ev.attacker_start_type === 'queen',
      isPromotion: !isReveal && Boolean(ev.promotion_choice),
      isCheck: Boolean(ev.is_check),
      isCheckmate,
      cameraProfile,
      duration,
      elapsed: 0,
      dustAccum: 0,
      trailAccum: 0,
      lastStepHalf: -1,
      moveState: {},
      rookState: {},
      landDustTriggered: false,
      checkTriggered: false,
      castleLocked: false,
      morphedQueen: false,
      morphedPromo: false,
      duel,
      revealCam,
      checkCam,
      savedCamPos,
      savedTarget,
      onImpact,
      onComplete,
    };
  }

  resetDragState() {
    this.dragActive = null;
    this.dragCandidate = null;
    if (this.dragHoverRing) this.dragHoverRing.visible = false;
  }

  finishDuel(anim) {
    // the director first detaches its pooled crack overlays from the pieces it hands back
    anim.duel.dispose();
    for (const m of anim.duel.meshes()) this.disposeMover(m);
    this.camera.position.copy(anim.savedCamPos);
    this.controls.target.copy(anim.savedTarget);
    if (this.camera.fov !== this.baseFov) {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
    this.resetDragState();
    this.setCombatStageFocus(0, null);
    this.bloomPass.strength = 0;
    if (this.duelVignette) this.duelVignette.classList.remove('active');
    this.controls.enabled = false;
    this.cameraNudgeTarget.set(0, 0, 0);
    // The duel ends on the checking square: point out the threatened King once the dust settles
    if (anim.isCheck && anim.checkKingW && anim.ev.captured_type !== 'king') {
      this.spawnCheckThreatPulse(anim.checkKingW.x, anim.checkKingW.z, anim.isCheckmate);
    }
    const cb = anim.onComplete;
    this.activeAnim = null;
    if (cb) cb();
  }

  setCombatStageFocus(amount, focusPoint = null) {
    const t = Math.max(0, Math.min(1, amount));
    if (this.hemiLight) this.hemiLight.intensity = this.hemiBase * (1 - 0.7 * t);
    if (this.keyLight) this.keyLight.intensity = this.keyBase * (1 - 0.78 * t);
    if (this.hall) this.hall.setFocus(t);
    if (this.centerGlow) this.centerGlow.intensity = (0.52 + Math.sin(this.elapsedTotal * 3.1) * 0.08) * (1 - 0.82 * t);
    if (this.scene.fog) this.scene.fog.density = this.baseFogDensity + 0.03 * t;
    if (this.highlightGroup) this.highlightGroup.visible = t < 0.35;

    if (this.duelSpot) {
      if (t > 0.01 && focusPoint) {
        this.duelSpot.position.set(focusPoint.x + 1.4, 4.4, focusPoint.z + 1.4);
        this.duelSpot.target.position.set(focusPoint.x, 0.52, focusPoint.z);
        this.duelSpot.intensity = 7.4 * t;
      } else {
        this.duelSpot.intensity = 0;
      }
    }

    // Smoothly fade out & hide all non-combatant board pieces so ONLY the two fighters stay in focus
    const pieceOpacity = Math.max(0, 1 - t * 1.15);
    this.pieceMeshes.forEach((mesh) => {
      mesh.visible = pieceOpacity > 0.02;
      if (mesh.visible) {
        this.setStandeeOpacity(mesh, pieceOpacity);
        if (mesh.userData.hqHalo) {
          mesh.userData.hqHalo.visible = pieceOpacity > 0.4;
        }
      }
    });
  }

  clearAnimations(grid = null) {
    if (this.activeAnim && this.activeAnim.savedCamPos) {
      this.camera.position.copy(this.activeAnim.savedCamPos);
      this.controls.target.copy(this.activeAnim.savedTarget);
    }
    if (this.camera.fov !== this.baseFov) {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
    this.resetDragState();
    this.setCombatStageFocus(0, null);
    if (this.duelVignette) this.duelVignette.classList.remove('active');
    this.controls.enabled = false;
    if (this.activeAnim?.duel) this.activeAnim.duel.dispose();
    this.activeAnim = null;
    this.particles = [];
    this.slashes = [];
    this.shockwaves = [];
    this.callouts = [];
    this.calloutLayer.innerHTML = '';
    this.sparks.clear();
    this.dust.clear();
    this.fx.clear();
    this.bloomPass.strength = 0;
    this.shaftAmount = 0;
    while (this.vfxGroup.children.length > 0) {
      this.disposeMover(this.vfxGroup.children[0]);
    }
    this.impactLight.intensity = 0;
    this.shakeTimer = 0;
    this.cameraNudge.set(0, 0, 0);
    this.cameraNudgeTarget.set(0, 0, 0);
    if (grid) this.syncBoardPieces(grid);
  }

  spawnDust3D(x, z, count = 2, spread = 0.25) {
    this.dust.emit(x, 0.04, z, count, { spread, speed: 0.6, size: 0.26, life: 0.6 });
  }

  getScreenDir(dx, dz) {
    const camForward = new THREE.Vector3();
    this.camera.getWorldDirection(camForward);
    const camRightX = -camForward.z;
    const camRightZ = camForward.x;
    return dx * camRightX + dz * camRightZ >= 0 ? 1 : -1;
  }

  getMoveAnimMode(pieceType) {
    if (pieceType === 'knight') return 'gallop';
    if (pieceType === 'bishop') return 'glide';
    if (pieceType === 'rook') return 'stomp';
    return 'march';
  }

  spawnMotionTrail(x, y, z) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xd6d3d1, transparent: true, opacity: 0.34 })
    );
    m.position.set(x + (Math.random() - 0.5) * 0.14, y, z + (Math.random() - 0.5) * 0.14);
    this.vfxGroup.add(m);
    this.particles.push({
      mesh: m,
      vx: (Math.random() - 0.5) * 0.35,
      vy: 0.15 + Math.random() * 0.25,
      vz: (Math.random() - 0.5) * 0.35,
      gravity: 0.0,
      life: 0.32,
      maxLife: 0.32,
      bounce: false,
    });
  }

  spawnLandingRing(x, z) {
    const wave = new THREE.Mesh(
      new THREE.RingGeometry(0.14, 0.24, 24),
      new THREE.MeshBasicMaterial({ color: 0xd4c8b4, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
    );
    wave.rotation.x = -Math.PI / 2;
    wave.position.set(x, 0.045, z);
    this.vfxGroup.add(wave);
    this.shockwaves.push({ mesh: wave, life: 0.28, maxLife: 0.28, maxScale: 2.2 });
    this.spawnDust3D(x, z, 6, 0.42);
  }

  spawnReveal3D(x, z) {
    // The disguise bursts off: a ring of golden embers, a hot flash, and a dust shockwave on the stone
    const core = new THREE.Vector3(x, 0.7, z);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      this.sparks.emit(core, new THREE.Vector3(Math.cos(a), 0.5, Math.sin(a)), 9, {
        speed: 2.6, spread: 0.5, up: 0.6, life: 0.6, width: 0.005,
      });
    }
    this.fx.spawnFlash(core, { size: 0.8, life: 0.12, color: [2.6, 2.1, 1.2] });
    this.dust.emit(x, 0.03, z, 14, { spread: 0.25, speed: 1.4, size: 0.38, life: 0.8, rise: 0.15 });
    const wave = new THREE.Mesh(
      new THREE.RingGeometry(0.2, 0.26, 40),
      new THREE.MeshBasicMaterial({ color: 0xd9b45a, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false })
    );
    wave.rotation.x = -Math.PI / 2;
    wave.position.set(x, 0.05, z);
    this.vfxGroup.add(wave);
    this.shockwaves.push({ mesh: wave, life: 0.4, maxLife: 0.4, maxScale: 3.2, base: 0.35 });

    this.impactLight.color.setHex(0xffd27a);
    this.impactLight.position.set(x, 1.2, z);
    this.impactLight.intensity = 4.5;
    this.shakeIntensity = 0.07;
    this.shakeTimer = 0.2;
  }

  spawnCallout(wx, wy, wz, text, color) {
    const el = document.createElement('div');
    el.className = 'callout-3d';
    el.textContent = text;
    el.style.color = color;
    this.calloutLayer.appendChild(el);
    this.callouts.push({ el, worldPos: new THREE.Vector3(wx, wy, wz), life: 0.88, maxLife: 0.88 });
  }

  spawnCheckThreatPulse(kx, kz, isCheckmate = false) {
    const col = isCheckmate ? 0xffd700 : 0xff3b30;
    const wave = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.34, 32),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.96, side: THREE.DoubleSide })
    );
    wave.rotation.x = -Math.PI / 2;
    wave.position.set(kx, 0.06, kz);
    this.vfxGroup.add(wave);
    this.shockwaves.push({ mesh: wave, life: 0.55, maxLife: 0.55, maxScale: 4.2 });

    this.impactLight.color.setHex(col);
    this.impactLight.position.set(kx, 1.4, kz);
    this.impactLight.intensity = 8.5;
    this.shakeIntensity = isCheckmate ? 0.13 : 0.075;
    this.shakeTimer = isCheckmate ? 0.32 : 0.18;
    this.spawnCallout(kx, 1.52, kz, isCheckmate ? 'CHECKMATE!' : 'CHECK!', isCheckmate ? '#ffd84d' : '#ff6b6b');
  }

  applyEventCamera(anim, p) {
    const prof = anim.cameraProfile;
    let targetFov = this.baseFov;

    if (prof === 'check_whip') {
      const ck = anim.checkCam;
      if (p < 0.44) {
        // Wide tactical view watching checking piece move without zooming
        const drift = Math.sin((p / 0.44) * Math.PI * 0.5) * 0.55;
        const len = Math.hypot(anim.dx, anim.dz) || 1;
        this.camera.position.set(
          anim.savedCamPos.x + (anim.dx / len) * drift,
          anim.savedCamPos.y,
          anim.savedCamPos.z + (anim.dz / len) * drift
        );
        this.controls.target.set(
          anim.savedTarget.x + (anim.dx / len) * drift,
          anim.savedTarget.y,
          anim.savedTarget.z + (anim.dz / len) * drift
        );
      } else if (p < 0.58) {
        const wt = easeOutCubic((p - 0.44) / 0.14);
        this.camera.position.lerpVectors(anim.savedCamPos, ck.camPos, wt);
        this.controls.target.lerpVectors(anim.savedTarget, ck.target, wt);
        targetFov = this.baseFov - 5.5 * wt;
      } else if (p < 0.82) {
        this.camera.position.copy(ck.camPos);
        this.controls.target.copy(ck.target);
        targetFov = this.baseFov - 5.5;
      } else {
        const bt = easeInOutQuad((p - 0.82) / 0.18);
        this.camera.position.lerpVectors(ck.camPos, anim.savedCamPos, bt);
        this.controls.target.lerpVectors(ck.target, anim.savedTarget, bt);
        targetFov = this.baseFov - 5.5 * (1 - bt);
      }
    } else if (prof === 'ascension_spiral') {
      const rc = anim.revealCam;
      if (p < 0.24) {
        const ct = easeOutCubic(p / 0.24);
        this.camera.position.lerpVectors(anim.savedCamPos, rc.duelCamPos, ct);
        this.controls.target.lerpVectors(anim.savedTarget, rc.duelTarget, ct);
        targetFov = this.baseFov - 4.0 * ct;
      } else if (p < 0.78) {
        const st = (p - 0.24) / 0.54;
        const ang = rc.baseAngle + st * 0.62;
        this.camera.position.set(
          anim.toW.x + Math.cos(ang) * rc.radius,
          2.25 + Math.sin(st * Math.PI) * 0.45,
          anim.toW.z + Math.sin(ang) * rc.radius
        );
        this.controls.target.copy(rc.duelTarget);
        targetFov = this.baseFov - 4.0;
      } else {
        const ct = easeInOutQuad((p - 0.78) / 0.22);
        const endAng = rc.baseAngle + 0.62;
        const endCam = new THREE.Vector3(anim.toW.x + Math.cos(endAng) * rc.radius, 2.25, anim.toW.z + Math.sin(endAng) * rc.radius);
        this.camera.position.lerpVectors(endCam, anim.savedCamPos, ct);
        this.controls.target.lerpVectors(rc.duelTarget, anim.savedTarget, ct);
        targetFov = this.baseFov - 4.0 * (1 - ct);
      }
    } else if (prof === 'castle_panorama') {
      // Wide panoramic pullback + back-rank horizontal sweep framing both King & Rook
      const midX = (anim.fromW.x + (anim.rookFromW ? anim.rookFromW.x : anim.toW.x)) * 0.5;
      const midZ = anim.fromW.z;
      const panAmp = Math.sin(p * Math.PI);
      const wideDir = anim.savedCamPos.clone().sub(anim.savedTarget).normalize();
      this.camera.position.set(
        anim.savedCamPos.x + wideDir.x * 1.15 * panAmp + (midX - anim.savedTarget.x) * 0.35 * panAmp,
        anim.savedCamPos.y - 0.65 * panAmp,
        anim.savedCamPos.z + wideDir.z * 1.15 * panAmp + (midZ - anim.savedTarget.z) * 0.20 * panAmp
      );
      this.controls.target.set(
        anim.savedTarget.x + (midX - anim.savedTarget.x) * 0.38 * panAmp,
        0.35,
        anim.savedTarget.z + (midZ - anim.savedTarget.z) * 0.28 * panAmp
      );
    } else if (prof === 'pawn_stride') {
      // Steady wide tactical frame with subtle lateral dolly parallax (NO repetitive close-up zoom!)
      const glide = Math.sin(p * Math.PI) * 0.55;
      const len = Math.hypot(anim.dx, anim.dz) || 1;
      const gx = (anim.dx / len) * glide;
      const gz = (anim.dz / len) * glide;
      this.camera.position.set(anim.savedCamPos.x + gx, anim.savedCamPos.y, anim.savedCamPos.z + gz);
      this.controls.target.set(anim.savedTarget.x + gx * 0.85, anim.savedTarget.y, anim.savedTarget.z + gz * 0.85);
    } else if (prof === 'knight_leap') {
      // Low side-arc sweep highlighting height & equestrian bound
      const arc = Math.sin(p * Math.PI);
      const ax = anim.attackerMesh.position.x;
      const az = anim.attackerMesh.position.z;
      const sideOffset = (this.flipped ? -1 : 1) * 1.15;
      const desiredTarget = new THREE.Vector3(ax, 0.35 + (anim.attackerMesh.position.y - 0.03) * 0.45, az);
      const desiredCam = new THREE.Vector3(
        ax + sideOffset,
        Math.max(4.4, anim.savedCamPos.y * 0.72),
        az + (this.flipped ? -5.8 : 5.8)
      );
      this.camera.position.lerpVectors(anim.savedCamPos, desiredCam, arc);
      this.controls.target.lerpVectors(anim.savedTarget, desiredTarget, arc);
      targetFov = this.baseFov + 2.8 * arc;
    } else if (prof === 'diagonal_orbit') {
      // Smooth diagonal corridor orbit around board center without abrupt plunge zoom
      const arc = Math.sin(p * Math.PI);
      const baseAngle = Math.atan2(anim.savedCamPos.z, anim.savedCamPos.x);
      const rad = Math.hypot(anim.savedCamPos.x, anim.savedCamPos.z) * (1.0 - 0.14 * arc);
      const sweepDir = (anim.dx >= 0 ? 1 : -1) * 0.22 * arc;
      this.camera.position.set(
        Math.cos(baseAngle + sweepDir) * rad,
        anim.savedCamPos.y * (1.0 - 0.12 * arc),
        Math.sin(baseAngle + sweepDir) * rad
      );
      this.controls.target.lerpVectors(
        anim.savedTarget,
        new THREE.Vector3(anim.attackerMesh.position.x * 0.45, 0.35, anim.attackerMesh.position.z * 0.45),
        arc
      );
    } else if (prof === 'heavy_dolly') {
      // Low heavy rank/file tracking dolly alongside the Rook charge
      const arc = Math.sin(p * Math.PI);
      const desiredTarget = new THREE.Vector3(anim.attackerMesh.position.x, 0.45, anim.attackerMesh.position.z);
      const desiredCam = new THREE.Vector3(
        anim.savedCamPos.x * 0.45 + anim.attackerMesh.position.x * 0.55,
        Math.max(3.6, anim.savedCamPos.y * 0.60),
        anim.savedCamPos.z * 0.45 + anim.attackerMesh.position.z * 0.55 + (this.flipped ? -4.2 : 4.2)
      );
      this.camera.position.lerpVectors(anim.savedCamPos, desiredCam, arc);
      this.controls.target.lerpVectors(anim.savedTarget, desiredTarget, arc);
    } else if (prof === 'royal_crane') {
      // High graceful crane sweep across Queen travel
      const arc = Math.sin(p * Math.PI);
      this.camera.position.set(
        anim.savedCamPos.x + (anim.attackerMesh.position.x - anim.savedTarget.x) * 0.42 * arc,
        anim.savedCamPos.y * (1.0 - 0.16 * arc),
        anim.savedCamPos.z + (anim.attackerMesh.position.z - anim.savedTarget.z) * 0.32 * arc
      );
      this.controls.target.set(
        anim.savedTarget.x + anim.attackerMesh.position.x * 0.45 * arc,
        0.38,
        anim.savedTarget.z + anim.attackerMesh.position.z * 0.45 * arc
      );
    } else {
      // regal_steady: minimal dignified framing shift
      const arc = Math.sin(p * Math.PI) * 0.35;
      this.camera.position.set(
        anim.savedCamPos.x + anim.dx * 0.18 * arc,
        anim.savedCamPos.y,
        anim.savedCamPos.z + anim.dz * 0.18 * arc
      );
      this.controls.target.set(
        anim.savedTarget.x + anim.dx * 0.25 * arc,
        anim.savedTarget.y,
        anim.savedTarget.z + anim.dz * 0.25 * arc
      );
    }

    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }
  }

  updateAnimation(dt) {
    // Ambient floating golden embers + warm center glow flicker
    if (this.hall) this.hall.update(dt, this.elapsedTotal);
    for (const em of this.embers) {
      em.mesh.position.y += em.speedY * dt;
      em.mesh.position.x = em.baseX + Math.sin(this.elapsedTotal * 1.4 + em.phase) * 0.25;
      em.mesh.position.z = em.baseZ + Math.cos(this.elapsedTotal * 1.1 + em.phase) * 0.25;
      if (em.mesh.position.y > 3.6) {
        em.mesh.position.y = 0.18;
      }
    }

    // Billboard standing warriors + vertex idle breathing + selected/HQ candidate lift
    this.pieceMeshes.forEach((mesh, key) => {
      this.orientStandeeTowardCamera(mesh);
      this.deformWarriorMesh(mesh, 'idle', this.elapsedTotal * 1.4 + mesh.userData.idlePhase);
      if (this.dragActive && this.dragActive.mesh === mesh) {
        if (mesh.userData.hqHalo) mesh.userData.hqHalo.rotation.y += dt * 1.9;
        return;
      }
      const [mr, mc] = key.split(',').map(Number);
      const isCandidate = this.hqCandidateRank >= 0 && mr === this.hqCandidateRank;
      const isCandHovered = isCandidate && mc === this.hqHoverCol;
      const isSelected = key === this.selectedSqKey;
      const targetY = isCandHovered
        ? 0.28 + Math.sin(this.elapsedTotal * 5.0) * 0.03
        : isCandidate
          ? 0.14 + Math.sin(this.elapsedTotal * 3.8 + mc * 0.45) * 0.04
          : isSelected
            ? 0.18 + Math.sin(this.elapsedTotal * 4.2) * 0.025
            : 0.03;
      mesh.position.y += (targetY - mesh.position.y) * Math.min(1, dt * 14);
      const targetScale = isCandHovered ? 1.13 : isCandidate ? 1.05 : isSelected ? 1.07 : 1.0;
      const s = mesh.scale.x + (targetScale - mesh.scale.x) * Math.min(1, dt * 12);
      mesh.scale.set(s, s, s);

      if (mesh.userData.hqHalo) {
        mesh.userData.hqHalo.rotation.y += dt * 1.9;
        const haloY = mesh.userData.haloBaseY ?? 1.30;
        mesh.userData.hqHalo.position.y = haloY + Math.sin(this.elapsedTotal * 3.2) * 0.04;
      }
    });

    for (const mesh of this.hqPulseMeshes) {
      const isBeacon = mesh.geometry?.type === 'CylinderGeometry';
      const pulse = Math.abs(Math.sin(this.elapsedTotal * 3.6));
      mesh.material.opacity = isBeacon ? 0.14 + 0.22 * pulse : 0.48 + 0.48 * pulse;
    }
    for (const tRing of this.targetPulseMeshes) {
      const sc = 0.96 + 0.07 * Math.sin(this.elapsedTotal * 4.0);
      tRing.scale.set(sc, sc, 1);
    }

    if (this.cameraTween) {
      const tw = this.cameraTween;
      tw.elapsed += dt;
      const t = easeOutCubic(tw.elapsed / tw.duration);
      this.camera.position.lerpVectors(tw.from, tw.to, t);
      this.controls.update();
      if (tw.elapsed >= tw.duration) this.cameraTween = null;
    }

    let vfxDt = dt;
    if (this.activeAnim) {
      const anim = this.activeAnim;
      const preP = Math.min(1, anim.elapsed / anim.duration);
      let timeScale = 1.0;

      if (anim.duel) {
        // Duels are fully driven by the director: real-time pacing with brief hit-stops only
        const res = anim.duel.update(dt);
        vfxDt = dt * res.timeScale;
        anim.attackerMesh = anim.duel.attacker;
        this.setCombatStageFocus(res.focus, res.center);
        this.bloomPass.strength = res.bloom;
        this.shaftAmount = res.focus;
        const cine = this.cinematicPass.uniforms;
        cine.uTime.value = this.elapsedTotal;
        cine.uGrain.value = 0.055 * res.focus;
        cine.uGrade.value = res.focus;
        cine.uVignette.value = 0.55 * res.focus;
        cine.uAberration.value = 0.0015 * res.focus + 0.012 * res.impact * res.impact;
        // depth of field focused on the duel
        cine.uNear.value = this.camera.near;
        cine.uFar.value = this.camera.far;
        const fp = (this._dofPoint ||= new THREE.Vector3()).set(res.center.x, 0.45, res.center.z);
        this.camera.updateMatrixWorld();
        cine.uFocus.value = Math.max(0.5, -fp.applyMatrix4(this.camera.matrixWorldInverse).z);
        cine.uDof.value = PERF_LEVELS[this.perf.level].noBlur ? 0 : res.focus;
        // brief directional motion blur during fast weapon swings (higher quality tiers only)
        cine.uMotionBlur.value = PERF_LEVELS[this.perf.level].noBlur ? 0 : (res.motionBlur || 0);
        if (res.blurDir) cine.uBlurDir.value.copy(res.blurDir);
        if (this.duelVignette && res.focus < 0.6) this.duelVignette.classList.remove('active');
        if (res.done) this.finishDuel(anim);
      } else {
        // Reveal / promotion keep a short, subtle slow-down on the transformation beat
        if (anim.isReveal && preP >= 0.46 && preP <= 0.58) timeScale = 0.55;

        const stepDt = dt * timeScale;
        vfxDt = stepDt;
        anim.elapsed += stepDt;
        const p = Math.min(1, anim.elapsed / anim.duration);

        if (anim.isReveal && this.duelVignette && p >= 0.88) {
          this.duelVignette.classList.remove('active');
        }

        anim.dustAccum += stepDt;
        if (anim.dustAccum >= 0.11 && p < 0.82 && !anim.attackerMesh.userData.sculpted) {
          anim.dustAccum = 0;
          this.spawnDust3D(anim.attackerMesh.position.x, anim.attackerMesh.position.z, 1);
        }

        const moveMode = this.getMoveAnimMode(anim.ev.attacker_start_type);
        const screenDir = this.getScreenDir(anim.dx, anim.dz);

        // Apply event-distinct camera choreography
        this.applyEventCamera(anim, p);

        this.setCombatStageFocus(0, null);

        if (anim.isReveal) {
          const t = easeInOutQuad(Math.min(1, p / 0.56));
          anim.attackerMesh.position.x = anim.fromW.x + anim.dx * t;
          anim.attackerMesh.position.z = anim.fromW.z + anim.dz * t;
          anim.attackerMesh.position.y = 0.03 + Math.sin(t * Math.PI) * 0.42;
          this.deformWarriorMesh(anim.attackerMesh, 'glide', p * Math.PI * 3.5, screenDir, 1.1);

          anim.trailAccum += stepDt;
          if (anim.trailAccum >= 0.045 && p < 0.65) {
            anim.trailAccum = 0;
            this.spawnMotionTrail(anim.attackerMesh.position.x, anim.attackerMesh.position.y + 0.5, anim.attackerMesh.position.z, 0xffd700);
          }

          if (!anim.morphedQueen && p >= 0.50) {
            anim.morphedQueen = true;
            this.spawnReveal3D(anim.toW.x, anim.toW.z);
            const curPos = anim.attackerMesh.position.clone();
            this.disposeMover(anim.attackerMesh);
            const queenMesh = this.createBoardPiece(anim.ev.attacker_color, 'queen', false);
            queenMesh.position.copy(curPos);
            this.orientStandeeTowardCamera(queenMesh);
            this.vfxGroup.add(queenMesh);
            anim.attackerMesh = queenMesh;
          }
        } else {
          // Piece-specific animated motion (plus Check Whip-Pan when move gives Check)
          const moveWindowEnd = anim.isCheck ? 0.44 : 0.84;
          const moveP = Math.max(0, Math.min(1, (p - 0.04) / (moveWindowEnd - 0.04)));
          const t = easeInOutQuad(moveP);
          anim.attackerMesh.position.x = anim.fromW.x + anim.dx * t;
          anim.attackerMesh.position.z = anim.fromW.z + anim.dz * t;
          const attBB = anim.attackerMesh.userData.billboardGroup;

          const dist = Math.hypot(anim.dx, anim.dz);
          if (anim.attackerMesh.userData.sculpted) {
            this.poseSculptedMove(anim.attackerMesh, anim.fromW, anim.toW, moveP, anim.ev.attacker_start_type, anim.moveState);
            if (anim.isKnight && moveP >= 1.0 && !anim.landDustTriggered) {
              anim.landDustTriggered = true;
              this.spawnLandingRing(anim.toW.x, anim.toW.z);
            }
          } else if (moveP > 0.0 && moveP < 1.0) {
            if (anim.isKnight) {
              const arc = Math.sin(t * Math.PI);
              anim.attackerMesh.position.y = 0.03 + arc * 1.44;
              attBB.rotation.z = 0.22 * screenDir * Math.cos(t * Math.PI);
              const squash = moveP > 0.86 ? 1.0 - Math.sin(((moveP - 0.86) / 0.14) * Math.PI) * 0.12 : 1.0 + arc * 0.10;
              anim.attackerMesh.scale.set(1 + (1 - squash) * 0.6, squash, 1);
              this.deformWarriorMesh(anim.attackerMesh, 'gallop', moveP * Math.PI * 2.6, screenDir, 1.2);
            } else if (anim.isBishop) {
              const lift = Math.sin(t * Math.PI) * 0.24;
              anim.attackerMesh.position.y = 0.03 + lift;
              attBB.rotation.z = -0.14 * screenDir * Math.sin(t * Math.PI);
              this.deformWarriorMesh(anim.attackerMesh, 'glide', moveP * Math.PI * 2.2, screenDir, 1.15);
              anim.trailAccum += stepDt;
              if (anim.trailAccum >= 0.06) {
                anim.trailAccum = 0;
                const trailCol = anim.ev.attacker_color === 'white' ? 0xffe49e : 0xff5a4f;
                this.spawnMotionTrail(anim.attackerMesh.position.x, anim.attackerMesh.position.y + 0.45, anim.attackerMesh.position.z, trailCol);
              }
            } else if (anim.isRook) {
              const steps = Math.max(2, Math.min(5, Math.round(dist * 1.1)));
              const stepPhase = t * Math.PI * steps;
              const stepIdx = Math.floor(t * steps);
              anim.attackerMesh.position.y = 0.03 + Math.abs(Math.sin(stepPhase)) * 0.085;
              attBB.rotation.z = -0.08 * screenDir * Math.sin(stepPhase);
              this.deformWarriorMesh(anim.attackerMesh, 'stomp', stepPhase, screenDir, 1.1);
              if (stepIdx !== anim.lastStepHalf && t > 0.12) {
                anim.lastStepHalf = stepIdx;
                this.spawnDust3D(anim.attackerMesh.position.x, anim.attackerMesh.position.z, 3, 0.28);
                this.shakeIntensity = 0.025;
                this.shakeTimer = 0.08;
              }
            } else {
              const steps = Math.max(2, Math.min(6, Math.round(dist * 1.35)));
              const stepPhase = t * Math.PI * steps;
              anim.attackerMesh.position.y = 0.03 + Math.abs(Math.sin(stepPhase)) * 0.075;
              attBB.rotation.z = -0.09 * screenDir * Math.sin(t * Math.PI);
              this.deformWarriorMesh(anim.attackerMesh, 'march', stepPhase, screenDir, anim.isQueen ? 1.25 : 1.0);

              if (anim.isQueen) {
                anim.trailAccum += stepDt;
                if (anim.trailAccum >= 0.065) {
                  anim.trailAccum = 0;
                  const trailCol = anim.ev.attacker_color === 'white' ? 0xfff0c2 : 0xff6b6b;
                  this.spawnMotionTrail(anim.attackerMesh.position.x, anim.attackerMesh.position.y + 0.55, anim.attackerMesh.position.z, trailCol);
                }
              }
            }
          } else {
            anim.attackerMesh.position.set(moveP <= 0 ? anim.fromW.x : anim.toW.x, 0.03, moveP <= 0 ? anim.fromW.z : anim.toW.z);
            attBB.rotation.z = 0;
            anim.attackerMesh.scale.set(1, 1, 1);
            this.deformWarriorMesh(anim.attackerMesh, 'idle', this.elapsedTotal * 1.6);
            if (anim.isKnight && moveP >= 1.0 && !anim.landDustTriggered) {
              anim.landDustTriggered = true;
              this.spawnLandingRing(anim.toW.x, anim.toW.z);
            }
          }

          if (anim.isCheck && anim.checkKingW && !anim.checkTriggered && p >= 0.50) {
            anim.checkTriggered = true;
            this.spawnCheckThreatPulse(anim.checkKingW.x, anim.checkKingW.z, anim.isCheckmate);
          }

          if (anim.isPromotion && !anim.morphedPromo && p >= 0.56) {
            anim.morphedPromo = true;
            this.spawnReveal3D(anim.toW.x, anim.toW.z);
            const curPos = anim.attackerMesh.position.clone();
            this.disposeMover(anim.attackerMesh);
            const promoMesh = this.createBoardPiece(anim.ev.attacker_color, anim.ev.promotion_choice, false);
            promoMesh.position.copy(curPos);
            this.orientStandeeTowardCamera(promoMesh);
            this.vfxGroup.add(promoMesh);
            anim.attackerMesh = promoMesh;
          }
        }

        this.orientStandeeTowardCamera(anim.attackerMesh);

        if (anim.rookMesh && anim.rookFromW && anim.rookToW) {
          const rookP = Math.max(0, Math.min(1, (p - 0.08) / 0.78));
          const rt = easeInOutQuad(rookP);
          const rookScreenDir = this.getScreenDir(anim.rookToW.x - anim.rookFromW.x, anim.rookToW.z - anim.rookFromW.z);
          anim.rookMesh.position.x = anim.rookFromW.x + (anim.rookToW.x - anim.rookFromW.x) * rt;
          anim.rookMesh.position.z = anim.rookFromW.z + (anim.rookToW.z - anim.rookFromW.z) * rt;
          if (anim.rookMesh.userData.sculpted) {
            this.poseSculptedMove(anim.rookMesh, anim.rookFromW, anim.rookToW, rookP, 'rook', anim.rookState);
          } else {
            anim.rookMesh.position.y = 0.03 + Math.abs(Math.sin(rt * Math.PI * 3)) * 0.065;
            this.orientStandeeTowardCamera(anim.rookMesh);
            this.deformWarriorMesh(anim.rookMesh, rt > 0 && rt < 1 ? 'stomp' : 'idle', rt * Math.PI * 3, rookScreenDir, 1.05);
          }
          if (!anim.castleLocked && p >= 0.84) {
            anim.castleLocked = true;
            this.spawnLandingRing(anim.toW.x, anim.toW.z);
          }
        }

        if (anim.elapsed >= anim.duration) {
          if (anim.savedCamPos) {
            this.camera.position.copy(anim.savedCamPos);
            this.controls.target.copy(anim.savedTarget);
          }
          if (this.camera.fov !== this.baseFov) {
            this.camera.fov = this.baseFov;
            this.camera.updateProjectionMatrix();
          }
          this.resetDragState();
          this.setCombatStageFocus(0, null);
          if (this.duelVignette) this.duelVignette.classList.remove('active');
          this.controls.enabled = false;
          this.cameraNudgeTarget.set(0, 0, 0);
          this.disposeMover(anim.attackerMesh);
          if (anim.rookMesh) this.disposeMover(anim.rookMesh);
          const cb = anim.onComplete;
          this.activeAnim = null;
          if (cb) cb();
        }
      }
    } else {
      this.cameraNudgeTarget.set(0, 0, 0);
    }

    this.sparks.update(vfxDt);
    if (!this.activeAnim || !this.activeAnim.duel) this.shaftAmount = Math.max(0, this.shaftAmount - dt * 3);
    this.shaft.update(dt, this.shaftAmount, this.duelSpot.position, this.duelSpot.target.position);
    this.dust.update(vfxDt);
    // staged warm-up effects must outlive their compile (unless a real fight needs the layer)
    if (!this._prewarming || this.activeAnim) this.fx.update(vfxDt);

    this.particles = this.particles.filter((pt) => {
      pt.life -= vfxDt;
      if (pt.life <= 0) {
        this.vfxGroup.remove(pt.mesh);
        return false;
      }
      pt.vy += pt.gravity * vfxDt;
      pt.mesh.position.x += pt.vx * vfxDt;
      pt.mesh.position.y += pt.vy * vfxDt;
      pt.mesh.position.z += pt.vz * vfxDt;
      if (pt.spin) {
        pt.mesh.rotation.x += pt.spin.x * vfxDt;
        pt.mesh.rotation.y += pt.spin.y * vfxDt;
        pt.mesh.rotation.z += pt.spin.z * vfxDt;
      }
      if (pt.bounce && pt.mesh.position.y < 0.05) {
        pt.mesh.position.y = 0.05;
        pt.vy = Math.abs(pt.vy) * 0.42;
        pt.vx *= 0.72;
        pt.vz *= 0.72;
        if (pt.spin) {
          pt.spin.x *= 0.55;
          pt.spin.y *= 0.55;
          pt.spin.z *= 0.55;
        }
      }
      pt.mesh.material.opacity = Math.max(0, pt.life / pt.maxLife);
      return true;
    });

    this.slashes = this.slashes.filter((sl) => {
      sl.life -= vfxDt;
      if (sl.life <= 0) {
        this.vfxGroup.remove(sl.mesh);
        return false;
      }
      sl.mesh.rotation.z += vfxDt * 7.5;
      sl.mesh.material.opacity = sl.life / sl.maxLife;
      return true;
    });

    this.shockwaves = this.shockwaves.filter((sw) => {
      sw.life -= vfxDt;
      if (sw.life <= 0) {
        this.vfxGroup.remove(sw.mesh);
        return false;
      }
      const t = 1 - sw.life / sw.maxLife;
      const sc = 1 + t * sw.maxScale;
      sw.mesh.scale.set(sc, sc, 1);
      sw.mesh.material.opacity = (sw.life / sw.maxLife) * (sw.base ?? 0.9);
      return true;
    });

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.callouts = this.callouts.filter((co) => {
      co.life -= dt;
      if (co.life <= 0) {
        co.el.remove();
        return false;
      }
      co.worldPos.y += dt * 0.7;
      const proj = co.worldPos.clone().project(this.camera);
      const sx = (proj.x * 0.5 + 0.5) * rect.width;
      const sy = (-proj.y * 0.5 + 0.5) * rect.height;
      co.el.style.left = `${sx}px`;
      co.el.style.top = `${sy}px`;
      co.el.style.opacity = Math.min(1, (co.life / co.maxLife) * 1.4).toFixed(2);
      return true;
    });

    if (this.impactLight.intensity > 0.05) {
      this.impactLight.intensity *= Math.pow(0.01, dt);
    } else {
      this.impactLight.intensity = 0;
    }

    // Smooth camera follow nudge & shake
    this.cameraNudge.lerp(this.cameraNudgeTarget, Math.min(1, dt * 8));
    const inCinematicZoom = Boolean(this.activeAnim && this.activeAnim.savedCamPos);
    const baseTarget = inCinematicZoom
      ? this.controls.target.clone()
      : new THREE.Vector3(this.cameraNudge.x, 0.2, this.cameraNudge.z);

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      // Smooth, decaying noise reads as a real camera jolt; per-frame white noise reads as jitter
      const fade = 0.5 * Math.min(1, this.shakeTimer / 0.12);
      const sx = smoothNoise(this.elapsedTotal * 24, 11) * this.shakeIntensity * fade;
      const sy = smoothNoise(this.elapsedTotal * 27, 12) * this.shakeIntensity * fade;
      this.controls.target.set(baseTarget.x + sx, baseTarget.y + sy, baseTarget.z);
    } else if (!inCinematicZoom) {
      this.controls.target.copy(baseTarget);
    }
  }

  // Something that casts a shadow may be moving: a move or fight, a drag, a lifted/bobbing
  // piece, or HQ candidates hovering. Keep re-rendering shadows for a short tail afterwards so
  // settling pieces and falling debris land with correct shadows.
  shadowsMayChange() {
    return Boolean(this.activeAnim || this.dragActive || this.particles.length || this.shakeTimer > 0);
  }

  // Gentle bobbing (selected piece, Hidden Queen candidates) moves shadows only slightly, so
  // those refresh at a quarter rate.
  shadowsBobbing() {
    return Boolean(this.selectedSqKey || this.hqCandidateRank >= 0);
  }

  // Compiled shaders are kept for the whole session. Fight effects create and dispose their
  // materials on every strike; three.js deletes a program when its last material goes, so each
  // slash, flash and splinter used to recompile its shader mid-fight (100+ ms hitches on D3D).
  pinCompiledPrograms() {
    const progs = this.renderer.info.programs;
    if (!progs || progs.length === this._pinnedProgramCount) return;
    for (const prog of progs) {
      if (!prog.hqPinned) {
        prog.hqPinned = true;
        prog.usedTimes += 1;
      }
    }
    this._pinnedProgramCount = progs.length;
  }

  // renderer.compileAsync, minus its crash: its poll assumes every material it compiled still has
  // a program, and one that doesn't kills the poll (the promise then never settles)
  compileScene(camera = this.camera) {
    const r = this.renderer;
    const pending = r.compile(this.scene, camera);
    return new Promise((resolve) => {
      const check = () => {
        for (const m of pending) {
          const prog = r.properties.get(m).currentProgram;
          if (!prog) (this._uncompiled ||= new Set()).add(`${m.type}:${m.name || ''}`);
          if (!prog || prog.isReady()) pending.delete(m);
        }
        if (pending.size === 0) resolve();
        else setTimeout(check, 10);
      };
      check();
    });
  }

  schedulePrewarm() {
    if (this._prewarmStarted) return;
    this._prewarmStarted = true;
    const run = () => this.prewarmFights().catch((err) => console.warn('Fight warm-up skipped', err));
    if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 2500 });
    else setTimeout(run, 800);
  }

  // The first capture used to freeze for seconds: ~50 shaders (warrior cards, effects, the
  // off-screen variants of every material for the bloom/film pipeline) compiled and a dozen
  // large textures uploaded at the moment of the first strike. This rehearses all of that
  // quietly after the hall has loaded: textures upload a few per frame, shaders compile in
  // parallel (KHR_parallel_shader_compile) from a staging set hidden under the board.
  async prewarmFights() {
    const r = this.renderer;
    const nextFrame = () => new Promise((res) => requestAnimationFrame(() => res()));
    const waitIdle = async () => {
      while (this.activeAnim || this.dragActive) await new Promise((res) => setTimeout(res, 250));
    };

    await waitIdle();
    const stage = new THREE.Group();
    stage.position.set(0, -4, 0); // below the hall floor (-0.8): never visible
    // marble fighters for both armies, a non-combatant fading out behind the fight, and one
    // break of each kind (solid fragments, fading fragments, fracture overlay)
    const pieces = [];
    const warmups = [];
    for (const c of ['white', 'black']) {
      const piece = this.createBoardPiece(c, c === 'white' ? 'rook' : 'knight', false);
      piece.position.x = c === 'white' ? -0.6 : 0.6;
      stage.add(piece);
      pieces.push(piece);
    }
    const fadingPiece = this.createBoardPiece('white', 'queen', true);
    this.setStandeeOpacity(fadingPiece, 0.5);
    stage.add(fadingPiece);
    pieces.push(fadingPiece);
    // statue warriors: cloaked king (double-sided cloak, steel blade), mounted knight with shield,
    // and a fading one (dropped weapons fade out with the debris)
    const warriors = [];
    for (const [c, t, x] of [['white', 'king', -1.8], ['black', 'knight', 1.8], ['black', 'bishop', 0]]) {
      const w = this.createWarriorPiece(c, t);
      w.position.set(x, 0, 1.2);
      stage.add(w);
      warriors.push(w);
    }
    const fadingWarrior = warriors[2];
    for (const m of [...fadingWarrior.userData.fadeMaterials, fadingWarrior.userData.steel]) {
      m.transparent = true;
      m.opacity = 0.5;
    }
    this.scene.add(stage);
    stage.updateMatrixWorld(true);
    for (const piece of [...pieces.slice(0, 2), warriors[0]]) warmups.push(stageMarbleWarmup(stage, piece));
    r.initTexture(getCrackTexture());
    // where the stone sits in each piece (what its fragments are cut from), measured once now
    for (const t of ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king']) {
      const probe = this.createBoardPiece('white', t, false);
      getVolumeProfile(probe);
      disposeChessPiece(probe);
    }

    // one of every fight effect, parked under the board for the duration
    const fxY = this.fx.group.position.y;
    this.fx.group.position.y = -0.6;
    const p = new THREE.Vector3(0, 0.5, 0);
    const axis = new THREE.Vector3(1, 0, 0);
    this.fx.spawnDecal(0, 0, 'crack');
    this.fx.spawnDecal(0, 0, 'scorch');
    this.fx.spawnDecal(0, 0, 'skid');
    this.fx.spawnLightRing(0, 0);
    this.fx.spawnFlash(p);
    this.dust.emit(0, -0.6, 0, 1, { life: 0.05 });
    this.sparks.emit(new THREE.Vector3(0, -0.6, 0), axis, 1, { life: 0.05 });

    try {
      // on-screen variants
      this._prewarming = true;
      const onScreen = this.compileScene();
      // off-screen (HDR, untonemapped) variants used while bloom/film grading is on
      const prevTarget = r.getRenderTarget();
      r.setRenderTarget(this.composer.renderTarget1);
      const offScreen = this.compileScene();
      r.setRenderTarget(prevTarget);
      const mirrored = this.boardReflection
        ? this.boardReflection.compileVariants((cam) => this.compileScene(cam))
        : Promise.resolve();
      const timeout = new Promise((res) => setTimeout(res, 10000));
      await Promise.race([Promise.all([onScreen, offScreen, mirrored]), timeout]);
      await waitIdle();
      // the post passes themselves, plus shadow-depth shaders for the fighters: one hidden
      // composer frame (immediately overdrawn by the normal frame) with a shadow refresh
      this._composerWarmFrames = 1;
      this.shadowHoldFrames = Math.max(this.shadowHoldFrames, 2);
      await nextFrame();
      await nextFrame();
    } finally {
      this.pinCompiledPrograms();
      this._prewarming = false;
      for (const fn of this._pendingDisposals?.splice(0) || []) fn();
      this.fx.clear();
      this.fx.group.position.y = fxY;
      this.scene.remove(stage);
      for (const w of warmups) w.dispose();
      for (const piece of [...pieces, ...warriors]) disposeChessPiece(piece);
      this.shadowHoldFrames = Math.max(this.shadowHoldFrames, 2);
      this.fightsPrewarmed = true;
    }
  }

  // three.js draws a transparent double-sided material as two passes (back faces, then front),
  // flipping material.side and flagging needsUpdate twice per object per frame. With the HQ
  // rings, fight cards and FX that cost ~20 ms of CPU a frame. Every such surface here is a
  // flat card or ring, so a single pass looks identical.
  forceSinglePassTransparents() {
    const seen = (this._singlePassSeen ||= new WeakSet());
    this.scene.traverseVisible((o) => {
      const mat = o.material;
      if (!mat) return;
      const list = Array.isArray(mat) ? mat : [mat];
      for (const m of list) {
        if (seen.has(m)) continue;
        seen.add(m);
        m.forceSinglePass = true;
      }
    });
  }

  animateLoop() {
    requestAnimationFrame(() => this.animateLoop());
    const now = performance.now();
    const rawMs = now - this.lastFrameTime;
    const dt = Math.min(0.05, rawMs / 1000);
    this.lastFrameTime = now;
    this.elapsedTotal += dt;
    this.updatePerfGovernor(rawMs);
    if (this._pendingPerfLevel != null && !this.activeAnim) this.setPerfLevel(this._pendingPerfLevel);

    this.updateAnimation(dt);
    this.controls.update();
    if (this.shadowsMayChange()) this.shadowHoldFrames = 45;
    const bobbing = this.shadowsBobbing();
    // pieces settle back onto the board when a selection or the HQ pick ends
    if (this.wasBobbing && !bobbing) this.shadowHoldFrames = Math.max(this.shadowHoldFrames, 30);
    this.wasBobbing = bobbing;
    this.shadowFrameCounter = (this.shadowFrameCounter || 0) + 1;
    if (this.shadowHoldFrames > 0) {
      this.shadowHoldFrames -= 1;
      this.renderer.shadowMap.needsUpdate = true;
    } else if (bobbing && this.shadowFrameCounter % 4 === 0) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.forceSinglePassTransparents();
    this.boardReflection?.setDuel(this.bloomPass.strength > 0.02);
    if (this.bloomPass.strength > 0.02) {
      this.composer.render(dt);
    } else if (this._composerWarmFrames > 0) {
      this._composerWarmFrames -= 1;
      this.bloomPass.strength = 0.03;
      this.composer.render(dt);
      this.bloomPass.strength = 0;
      this.renderer.render(this.scene, this.camera);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.pinCompiledPrograms();
  }
}
