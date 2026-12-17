/**
 * AAA Photorealistic 3D Warrior Battle Arena for Hidden Queen Chess (Three.js).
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

const THEME_PALETTES = {
  battleground: {
    name: 'Stone',
    lightHex: '#b8ab92',
    darkHex: '#434a54',
    frameHex: '#1f1b17',
    trimHex: '#947c54',
    bg: 0x10131a,
    roughness: 0.78,
    grain: 26,
  },
  ocean: {
    name: 'Ocean',
    lightHex: '#82a7c7',
    darkHex: '#467096',
    frameHex: '#192231',
    trimHex: '#5e7fa3',
    bg: 0x0e1520,
    roughness: 0.44,
    grain: 14,
  },
  wood: {
    name: 'Wood',
    lightHex: '#e6cfa8',
    darkHex: '#96643c',
    frameHex: '#28170b',
    trimHex: '#966b3c',
    bg: 0x16100b,
    roughness: 0.52,
    grain: 22,
  },
  forest: {
    name: 'Forest',
    lightHex: '#dde2c0',
    darkHex: '#5d8242',
    frameHex: '#182217',
    trimHex: '#56783e',
    bg: 0x0e160f,
    roughness: 0.70,
    grain: 18,
  },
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

function createProceduralTileTextures(baseHex, grainStrength = 20, isLight = true) {
  const size = 256;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');

  const bumpCv = document.createElement('canvas');
  bumpCv.width = size;
  bumpCv.height = size;
  const bCtx = bumpCv.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  const bImg = bCtx.getImageData(0, 0, size, size);
  const bd = bImg.data;

  let seed = isLight ? 1337 : 7331;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * grainStrength;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));

    const bn = 128 + n * 1.9;
    bd[i] = bd[i + 1] = bd[i + 2] = Math.max(0, Math.min(255, bn));
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  // Weathered cracks / veins in both diffuse & bump
  ctx.strokeStyle = isLight ? 'rgba(40, 34, 26, 0.16)' : 'rgba(12, 15, 20, 0.30)';
  ctx.lineWidth = 1.5;
  bCtx.strokeStyle = 'rgba(30, 30, 30, 0.55)';
  bCtx.lineWidth = 1.8;

  for (let k = 0; k < 5; k++) {
    ctx.beginPath();
    bCtx.beginPath();
    let x = rand() * size;
    let y = rand() * size;
    ctx.moveTo(x, y);
    bCtx.moveTo(x, y);
    for (let s = 0; s < 3; s++) {
      x += (rand() - 0.5) * 74;
      y += (rand() - 0.5) * 74;
      ctx.lineTo(x, y);
      bCtx.lineTo(x, y);
    }
    ctx.stroke();
    bCtx.stroke();
  }

  // Chiseled tile bevel
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, size, size);

  bCtx.strokeStyle = 'rgba(215, 215, 215, 0.6)';
  bCtx.lineWidth = 5;
  bCtx.strokeRect(3, 3, size - 6, size - 6);
  bCtx.strokeStyle = 'rgba(40, 40, 40, 0.8)';
  bCtx.lineWidth = 4;
  bCtx.strokeRect(0, 0, size, size);

  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCv);
  return { map, bumpMap };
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
    this.scene.background = new THREE.Color(THEME_PALETTES.battleground.bg);
    this.scene.fog = new THREE.FogExp2(THEME_PALETTES.battleground.bg, 0.016);

    const w = Math.max(1, containerEl.clientWidth);
    const h = Math.max(1, containerEl.clientHeight);
    this.baseFov = w / h < 0.95 ? 43 : 38;
    this.camera = new THREE.PerspectiveCamera(this.baseFov, w / h, 0.1, 65);
    this.camera.position.set(0, 8.2, 8.6);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.25));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    containerEl.appendChild(this.renderer.domElement);

    // Real studio reflections on metallic trim, pedestals, and board frame
    this.scene.environment = buildProceduralEnvironment(this.renderer);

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
    if (grid) this.syncBoardPieces(grid);
  }

  setupLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xd9e4f5, 0x3b3328, 0.82);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff1d6, 1.9);
    const key = this.keyLight;
    key.position.set(6, 12.5, 7.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 32;
    const d = 5.8;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0004;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x8bb6ff, 0.78);
    rim.position.set(-7.5, 6.5, -8.5);
    this.scene.add(rim);

    // Subtle warm center arena fill
    this.centerGlow = new THREE.PointLight(0xffcf88, 0.55, 11);
    this.centerGlow.position.set(0, 3.6, 0);
    this.scene.add(this.centerGlow);
  }

  buildBoard() {
    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);

    const pal = THEME_PALETTES[this.themeId];
    // Tiered stone/carved arena base
    this.frameMesh = new THREE.Mesh(
      new THREE.BoxGeometry(9.05, 0.42, 9.05),
      new THREE.MeshStandardMaterial({ color: pal.frameHex, roughness: 0.72, metalness: 0.25 })
    );
    this.frameMesh.position.y = -0.25;
    this.frameMesh.receiveShadow = true;
    this.boardGroup.add(this.frameMesh);

    this.plinthMesh = new THREE.Mesh(
      new THREE.BoxGeometry(9.55, 0.24, 9.55),
      new THREE.MeshStandardMaterial({ color: 0x12141a, roughness: 0.85, metalness: 0.2 })
    );
    this.plinthMesh.position.y = -0.54;
    this.plinthMesh.receiveShadow = true;
    this.boardGroup.add(this.plinthMesh);

    this.trimMesh = new THREE.Mesh(
      new THREE.BoxGeometry(8.26, 0.09, 8.26),
      new THREE.MeshStandardMaterial({ color: pal.trimHex, roughness: 0.34, metalness: 0.78 })
    );
    this.trimMesh.position.y = -0.045;
    this.boardGroup.add(this.trimMesh);

    // Four metallic corner rivets on the board frame
    const studMat = new THREE.MeshStandardMaterial({ color: 0xd4a638, roughness: 0.25, metalness: 0.9 });
    const studGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.08, 12);
    for (const [sx, sz] of [[-4.32, -4.32], [4.32, -4.32], [-4.32, 4.32], [4.32, 4.32]]) {
      const stud = new THREE.Mesh(studGeo, studMat);
      stud.position.set(sx, -0.01, sz);
      stud.castShadow = true;
      this.boardGroup.add(stud);
    }

    const lightTex = createProceduralTileTextures(pal.lightHex, pal.grain, true);
    const darkTex = createProceduralTileTextures(pal.darkHex, pal.grain, false);
    this.lightTileMat = new THREE.MeshStandardMaterial({
      map: lightTex.map,
      bumpMap: lightTex.bumpMap,
      bumpScale: 0.032,
      roughness: pal.roughness,
      metalness: 0.06,
    });
    this.darkTileMat = new THREE.MeshStandardMaterial({
      map: darkTex.map,
      bumpMap: darkTex.bumpMap,
      bumpScale: 0.036,
      roughness: pal.roughness,
      metalness: 0.10,
    });

    this.tileGeo = new THREE.BoxGeometry(0.99, 0.10, 0.99);
    this.tileMeshes = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const isLight = (r + c) % 2 === 0;
        const tile = new THREE.Mesh(this.tileGeo, isLight ? this.lightTileMat : this.darkTileMat);
        const pos = this.sqToWorld(r, c);
        tile.position.set(pos.x, -0.02 + (isLight ? 0.004 : 0), pos.z);
        tile.receiveShadow = true;
        tile.userData = { row: r, col: c };
        this.boardGroup.add(tile);
        this.tileMeshes.push(tile);
      }
    }

    this.buildCoordLabels();
  }

  buildAmbientEmbers() {
    this.embers = [];
    const emberGeo = new THREE.SphereGeometry(0.022, 5, 5);
    for (let i = 0; i < 26; i++) {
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
      const cv = document.createElement('canvas');
      cv.width = 64;
      cv.height = 64;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#d8c9a8';
      ctx.font = 'bold 34px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, 32, 32);
      const tex = new THREE.CanvasTexture(cv);
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.36), mat);
      mesh.rotation.x = -Math.PI / 2;
      if (this.flipped) mesh.rotation.z = Math.PI;
      return mesh;
    };

    for (let i = 0; i < 8; i++) {
      const fm = makeTextPlane(String.fromCharCode(97 + i));
      fm.position.set(i - 3.5, 0.045, this.flipped ? -4.26 : 4.26);
      this.coordGroup.add(fm);

      const rm = makeTextPlane(String(8 - i));
      rm.position.set(this.flipped ? 4.26 : -4.26, 0.045, i - 3.5);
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

  setGroundCombatMode(mesh, enabled, attackSide = 1) {
    const ud = mesh?.userData;
    if (!ud) return;
    ud.pedestal.visible = !enabled;
    ud.medalGroup.visible = !enabled;
    ud.shadowDisc.visible = enabled;
    ud.duelGearGroup.visible = enabled;
    ud.cardMesh.position.y = enabled ? ud.groundCardY : ud.boardCardY;
    if (ud.weaponTrail) {
      ud.weaponTrail.visible = false;
      ud.trailMat.opacity = 0;
    }
    if (enabled) {
      ud.swordArm.position.set(0.16 * attackSide, ud.cardH * 0.55, 0.08);
      ud.swordArm.rotation.set(0, 0, -0.32 * attackSide);
      ud.duelWeapon.position.set(0.10 * attackSide, 0.16, 0.05);
      ud.duelWeapon.rotation.set(0, 0, -0.20 * attackSide);
      ud.shieldArm.position.set(0.14 * attackSide, ud.cardH * 0.43, 0.16);
      ud.shieldArm.rotation.set(0, 0.35 * attackSide, 0);
      ud.duelShield.position.set(0, 0, 0.02);
      ud.duelShield.rotation.set(0, 0, 0);
      ud.cloakMesh.scale.x = 1;
      ud.cloakMesh.position.x = -0.06 * attackSide;
    }
  }

  setStandeeOpacity(mesh, opacity) {
    const mats = mesh?.userData?.fadeMaterials;
    if (!mats) return;
    const clamped = Math.max(0, Math.min(1, opacity));
    for (const m of mats) {
      m.opacity = clamped;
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
    const aspect = w / h;
    // Scale camera distance gently on narrow portrait screens so all 8 files fit comfortably
    const aspectBoost = aspect < 1.0 ? 1.0 + (1.0 - aspect) * 0.58 : 1.0;
    const zSign = this.flipped ? -1 : 1;

    if (preset === 'top') {
      return new THREE.Vector3(0, 12.6 * aspectBoost, 1.15 * zSign * aspectBoost);
    }
    return new THREE.Vector3(0, 8.1 * aspectBoost, 8.7 * zSign * aspectBoost);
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
    const pal = THEME_PALETTES[themeId];
    this.scene.background = new THREE.Color(pal.bg);
    this.scene.fog.color.setHex(pal.bg);
    this.frameMesh.material.color.set(pal.frameHex);
    this.trimMesh.material.color.set(pal.trimHex);

    const lightTex = createProceduralTileTextures(pal.lightHex, pal.grain, true);
    this.lightTileMat.map = lightTex.map;
    this.lightTileMat.bumpMap = lightTex.bumpMap;
    this.lightTileMat.roughness = pal.roughness;
    this.lightTileMat.needsUpdate = true;

    const darkTex = createProceduralTileTextures(pal.darkHex, pal.grain, false);
    this.darkTileMat.map = darkTex.map;
    this.darkTileMat.bumpMap = darkTex.bumpMap;
    this.darkTileMat.roughness = pal.roughness;
    this.darkTileMat.needsUpdate = true;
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

  handleResize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Slightly widen FOV on portrait viewports so edges stay crisp and roomy
    this.baseFov = aspect < 0.95 ? 43 : 38;
    if (!this.activeAnim) {
      this.camera.fov = this.baseFov;
    }
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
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

      let dropSq = this.raycastSquare(e);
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

  raycastSquare(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const hits = this.raycaster.intersectObjects(this.tileMeshes, false);
    if (hits.length > 0) return hits[0].object.userData;

    const pieceHits = this.raycaster.intersectObjects(this.pieceGroup.children, true);
    if (pieceHits.length > 0) {
      const p = pieceHits[0].point;
      const col = Math.round(p.x + 3.5);
      const row = Math.round(p.z + 3.5);
      if (row >= 0 && row < 8 && col >= 0 && col < 8) return { row, col };
    }
    return null;
  }

  syncBoardPieces(grid, hiddenKeys = new Set()) {
    this.dragActive = null;
    this.dragCandidate = null;
    if (this.dragHoverRing) this.dragHoverRing.visible = false;
    while (this.pieceGroup.children.length > 0) {
      this.pieceGroup.remove(this.pieceGroup.children[0]);
    }
    this.pieceMeshes.clear();

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const key = `${r},${c}`;
        if (hiddenKeys.has(key)) continue;
        const p = grid[r][c];
        if (!p) continue;
        const mesh = this.createWarriorStandee(p.color, p.display_type, p.show_hq_badge);
        const pos = this.sqToWorld(r, c);
        mesh.position.set(pos.x, 0.03, pos.z);
        this.orientStandeeTowardCamera(mesh);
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

  computeDuelCamera(fromW, capW) {
    const dx = capW.x - fromW.x;
    const dz = capW.z - fromW.z;
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len;
    const fz = dz / len;

    const toCamX = this.camera.position.x - capW.x;
    const toCamZ = this.camera.position.z - capW.z;
    const p1x = -fz;
    const p1z = fx;
    const dot1 = p1x * toCamX + p1z * toCamZ;
    const sx = dot1 >= 0 ? p1x : -p1x;
    const sz = dot1 >= 0 ? p1z : -p1z;

    const baseSideAngle = Math.atan2(sz, sx);
    const aspect = Math.max(1, this.container.clientWidth) / Math.max(1, this.container.clientHeight);
    const distScale = aspect < 0.95 ? 3.15 : 2.75;
    const duelTarget = new THREE.Vector3(capW.x, 0.54, capW.z);
    const duelCamPos = new THREE.Vector3(
      capW.x + sx * distScale - fx * 0.18,
      1.38,
      capW.z + sz * distScale - fz * 0.18
    );
    return { fx, fz, sx, sz, distScale, baseSideAngle, duelTarget, duelCamPos };
  }

  computeEnPassantCamera(fromW, toW, capW) {
    const dx = toW.x - fromW.x;
    const dz = toW.z - fromW.z;
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len;
    const fz = dz / len;
    const midX = (capW.x + toW.x) * 0.5;
    const midZ = (capW.z + toW.z) * 0.5;
    const toCamX = this.camera.position.x - midX;
    const toCamZ = this.camera.position.z - midZ;
    const p1x = -fz;
    const p1z = fx;
    const dot1 = p1x * toCamX + p1z * toCamZ;
    const sx = dot1 >= 0 ? p1x : -p1x;
    const sz = dot1 >= 0 ? p1z : -p1z;

    const target = new THREE.Vector3(midX, 0.52, midZ);
    const camPos = new THREE.Vector3(
      midX + sx * 2.85 - fx * 0.75,
      1.44,
      midZ + sz * 2.85 - fz * 0.75
    );
    return { fx, fz, sx, sz, target, camPos };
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
    if (ev.is_checkmate && checkKingW) return 'checkmate_duel';
    if (ev.is_en_passant) return 'en_passant_ambush';
    if (ev.is_capture) return 'duel_director';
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

    const attackerMesh = this.createWarriorStandee(ev.attacker_color, ev.attacker_start_type, false);
    attackerMesh.position.set(fromW.x, 0.03, fromW.z);
    this.orientStandeeTowardCamera(attackerMesh);
    this.vfxGroup.add(attackerMesh);

    const dx = toW.x - fromW.x;
    const dz = toW.z - fromW.z;

    let defenderMesh = null;
    if (ev.is_capture && ev.captured_color && ev.captured_type) {
      defenderMesh = this.createWarriorStandee(ev.captured_color, ev.captured_type, false);
      defenderMesh.position.set(capW.x, 0.03, capW.z);
      this.orientStandeeTowardCamera(defenderMesh);
      this.vfxGroup.add(defenderMesh);
    }

    let checkKingMesh = null;
    if (ev.is_checkmate && checkKingW) {
      const kingColor = ev.attacker_color === 'white' ? 'black' : 'white';
      checkKingMesh = this.createWarriorStandee(kingColor, 'king', false);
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
      rookMesh = this.createWarriorStandee(ev.attacker_color, 'rook', false);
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
    let duration = dist >= 3.2 ? 1.55 : 1.25;
    let duelCam = null;
    let epCam = null;
    let revealCam = null;
    let checkCam = checkKingW ? this.computeCheckKingCamera(checkKingW, toW, savedCamPos, savedTarget) : null;

    if (isCheckmate) {
      duration = ev.is_capture ? 4.35 : 3.85;
      duelCam = this.computeDuelCamera(ev.is_capture ? capW : toW, checkKingW);
      if (this.duelVignette) this.duelVignette.classList.add('active');
    } else if (isEnPassant) {
      duration = 2.35;
      epCam = this.computeEnPassantCamera(fromW, toW, capW);
      if (this.duelVignette) this.duelVignette.classList.add('active');
    } else if (ev.is_capture) {
      duration = isReveal ? 3.35 : (ev.is_check ? 3.30 : 3.05);
      duelCam = this.computeDuelCamera(fromW, capW);
      if (this.duelVignette) this.duelVignette.classList.add('active');
    } else if (isReveal || ev.promotion_choice) {
      duration = 1.80;
      revealCam = this.computeRevealCamera(toW);
      if (this.duelVignette) this.duelVignette.classList.add('active');
    } else if (ev.is_check && checkKingW) {
      duration = 1.95;
    } else if (isKnight || ev.is_castling) {
      duration = 1.65;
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
      bindSparkAccum: 0,
      lastStepHalf: -1,
      capGuardFallen: false,
      clash1Triggered: false,
      clash2Triggered: false,
      guardBreakTriggered: false,
      finisherTriggered: false,
      disarmTriggered: false,
      crownDropped: false,
      fallDustTriggered: false,
      landDustTriggered: false,
      checkTriggered: false,
      castleLocked: false,
      morphedQueen: false,
      morphedPromo: false,
      hitstopTimer: 0,
      duelCam,
      epCam,
      revealCam,
      checkCam,
      savedCamPos,
      savedTarget,
      onImpact,
      onComplete,
    };
  }

  setCombatStageFocus(amount, focusPoint = null) {
    const t = Math.max(0, Math.min(1, amount));
    if (this.hemiLight) this.hemiLight.intensity = 0.82 - 0.64 * t;
    if (this.keyLight) this.keyLight.intensity = 1.9 - 1.48 * t;
    if (this.centerGlow) this.centerGlow.intensity = (0.52 + Math.sin(this.elapsedTotal * 3.1) * 0.08) * (1 - 0.82 * t);
    if (this.scene.fog) this.scene.fog.density = 0.016 + 0.042 * t;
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
    this.dragActive = null;
    this.dragCandidate = null;
    if (this.dragHoverRing) this.dragHoverRing.visible = false;
    this.setCombatStageFocus(0, null);
    if (this.duelVignette) this.duelVignette.classList.remove('active');
    this.controls.enabled = false;
    this.activeAnim = null;
    this.particles = [];
    this.slashes = [];
    this.shockwaves = [];
    this.callouts = [];
    this.calloutLayer.innerHTML = '';
    while (this.vfxGroup.children.length > 0) {
      this.vfxGroup.remove(this.vfxGroup.children[0]);
    }
    this.impactLight.intensity = 0;
    this.shakeTimer = 0;
    this.cameraNudge.set(0, 0, 0);
    this.cameraNudgeTarget.set(0, 0, 0);
    if (grid) this.syncBoardPieces(grid);
  }

  spawnDust3D(x, z, count = 2, spread = 0.25) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.065 + Math.random() * 0.055, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0xc2b6a1, transparent: true, opacity: 0.52 })
      );
      m.position.set(x + (Math.random() - 0.5) * spread, 0.07, z + (Math.random() - 0.5) * spread);
      this.vfxGroup.add(m);
      this.particles.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 0.8,
        vy: 0.35 + Math.random() * 0.45,
        vz: (Math.random() - 0.5) * 0.8,
        gravity: 0.2,
        life: 0.36,
        maxLife: 0.36,
        bounce: false,
      });
    }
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

  spawnShieldFlash(x, y, z) {
    // Realistic subtle dust & stone-grit burst upon heavy shield block (no neon rings)
    this.spawnDust3D(x, z, 3, 0.24);
    this.impactLight.color.setHex(0xf1f5f9);
    this.impactLight.position.set(x, y, z);
    this.impactLight.intensity = 2.6;
  }

  spawnClash3D(x, z, attackerColor, isAmbush, intensity = 'heavy') {
    const isLight = intensity === 'light';

    // Realistic gritty battlefield dust & stone debris bursts (no weird colored sparks!)
    this.spawnDust3D(x, z, isLight ? 5 : 11, isLight ? 0.34 : 0.56);

    const wave = new THREE.Mesh(
      new THREE.RingGeometry(0.16, 0.26, 28),
      new THREE.MeshBasicMaterial({
        color: 0xd6d3d1,
        transparent: true,
        opacity: isLight ? 0.28 : 0.44,
        side: THREE.DoubleSide,
      })
    );
    wave.rotation.x = -Math.PI / 2;
    wave.position.set(x, 0.05, z);
    this.vfxGroup.add(wave);
    this.shockwaves.push({ mesh: wave, life: 0.32, maxLife: 0.32, maxScale: isLight ? 1.8 : 2.8 });

    this.impactLight.color.setHex(0xf8fafc);
    this.impactLight.position.set(x, 1.2, z);
    this.impactLight.intensity = isLight ? 3.2 : 5.5;
    this.shakeIntensity = isLight ? 0.045 : (isAmbush ? 0.13 : 0.095);
    this.shakeTimer = isLight ? 0.14 : 0.26;

    if (!isLight) {
      const text = isAmbush ? 'AMBUSH!' : ['SLAIN!', 'STRIKE!', 'VICTORY!'][Math.floor(Math.random() * 3)];
      this.spawnCallout(x, 1.38, z, text, isAmbush ? '#ffd84d' : '#ffe8be');
    } else {
      this.spawnCallout(x, 1.26, z, 'CLANG!', '#ffffff');
    }
  }

  spawnReveal3D(x, z) {
    for (let i = 0; i < 34; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.0 + Math.random() * 2.4;
      const m = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.045, 0),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xffd700 : 0xfff3b0, transparent: true, opacity: 1 })
      );
      m.position.set(x, 0.65, z);
      this.vfxGroup.add(m);
      this.particles.push({
        mesh: m,
        vx: Math.cos(a) * spd,
        vy: 1.6 + Math.random() * 2.2,
        vz: Math.sin(a) * spd,
        gravity: -4.5,
        life: 0.58,
        maxLife: 0.58,
        bounce: false,
      });
    }
    const wave = new THREE.Mesh(
      new THREE.RingGeometry(0.2, 0.34, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd700, transparent: true, opacity: 0.95, side: THREE.DoubleSide })
    );
    wave.rotation.x = -Math.PI / 2;
    wave.position.set(x, 0.055, z);
    this.vfxGroup.add(wave);
    this.shockwaves.push({ mesh: wave, life: 0.48, maxLife: 0.48, maxScale: 4.6 });

    this.impactLight.color.setHex(0xffd700);
    this.impactLight.position.set(x, 1.35, z);
    this.impactLight.intensity = 9.0;
    this.shakeIntensity = 0.095;
    this.shakeTimer = 0.24;
    this.spawnCallout(x, 1.48, z, 'HIDDEN QUEEN!', '#ffd84d');
  }

  spawnCallout(wx, wy, wz, text, color) {
    const el = document.createElement('div');
    el.className = 'callout-3d';
    el.textContent = text;
    el.style.color = color;
    this.calloutLayer.appendChild(el);
    this.callouts.push({ el, worldPos: new THREE.Vector3(wx, wy, wz), life: 0.88, maxLife: 0.88 });
  }

  spawnDroppedGear(x, z, fx, fz, isWhite = true) {
    const steelMat = new THREE.MeshStandardMaterial({
      color: isWhite ? 0xeef3fa : 0x9aa3b2,
      metalness: 0.9,
      roughness: 0.2,
      transparent: true,
      opacity: 1,
    });
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.56, 0.018), steelMat);
    blade.position.set(x, 0.65, z);
    this.vfxGroup.add(blade);
    this.particles.push({
      mesh: blade,
      vx: fx * 1.45 + (Math.random() - 0.5) * 0.8,
      vy: 2.3,
      vz: fz * 1.45 + (Math.random() - 0.5) * 0.8,
      gravity: -9.8,
      life: 0.88,
      maxLife: 0.88,
      bounce: true,
      spin: { x: 9.5, y: 5.5, z: 12.0 },
    });

    const shieldMat = new THREE.MeshStandardMaterial({
      color: isWhite ? 0xd9a84e : 0x8b1e24,
      metalness: 0.72,
      roughness: 0.3,
      transparent: true,
      opacity: 1,
    });
    const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.11, 0.32, 6), shieldMat);
    shield.scale.set(1, 1, 0.22);
    shield.position.set(x, 0.55, z);
    this.vfxGroup.add(shield);
    this.particles.push({
      mesh: shield,
      vx: -fz * 1.2 + fx * 0.65,
      vy: 1.9,
      vz: fx * 1.2 + fz * 0.65,
      gravity: -9.4,
      life: 0.90,
      maxLife: 0.90,
      bounce: true,
      spin: { x: 7.0, y: 9.0, z: -8.0 },
    });
  }

  spawnDissolveEmbers(x, z) {
    // Muted stone-ash & dust motes on collapse (no colored embers/confetti)
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.04 + Math.random() * 0.03, 6, 6),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xa8a29e : 0xcbd5e1, transparent: true, opacity: 0.52 })
      );
      m.position.set(x + (Math.random() - 0.5) * 0.55, 0.08 + Math.random() * 0.18, z + (Math.random() - 0.5) * 0.55);
      this.vfxGroup.add(m);
      this.particles.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 0.45,
        vy: 0.45 + Math.random() * 0.65,
        vz: (Math.random() - 0.5) * 0.45,
        gravity: 0.2,
        life: 0.42 + Math.random() * 0.20,
        maxLife: 0.62,
        bounce: false,
      });
    }
  }

  spawnBladeBindSparks(x, z, count = 2) {
    // Subtle neutral dust puffs & steel light flicker on sword lock (no colorful sparks)
    this.spawnDust3D(x, z, count, 0.18);
    this.impactLight.color.setHex(0xf8fafc);
    this.impactLight.position.set(x, 0.85, z);
    this.impactLight.intensity = 2.4;
  }

  spawnDroppedCrown(x, z, fx, fz) {
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xffd700,
      emissive: 0x885500,
      metalness: 0.92,
      roughness: 0.18,
      transparent: true,
      opacity: 1,
    });
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.032, 8, 18), goldMat);
    crown.position.set(x, 1.05, z);
    this.vfxGroup.add(crown);
    this.particles.push({
      mesh: crown,
      vx: -fz * 1.1 + fx * 0.9,
      vy: 3.1,
      vz: fx * 1.1 + fz * 0.9,
      gravity: -9.6,
      life: 1.05,
      maxLife: 1.05,
      bounce: true,
      spin: { x: 11.0, y: 8.0, z: -10.0 },
    });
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

    if (prof === 'checkmate_duel') {
      const dc = anim.duelCam;
      const arenaMid = anim.checkKingW;
      const kingDuelStart = anim.isCapture ? 0.24 : 0.12;
      if (p < kingDuelStart) {
        const ct = easeOutCubic(p / kingDuelStart);
        this.camera.position.lerpVectors(anim.savedCamPos, dc.duelCamPos, ct);
        this.controls.target.lerpVectors(anim.savedTarget, dc.duelTarget, ct);
        targetFov = this.baseFov - 5.5 * ct;
      } else if (p < 0.88) {
        // Dramatic sweeping orbital & low hero finisher camera around King's final stand
        const dtNorm = (p - kingDuelStart) / (0.88 - kingDuelStart);
        const ang = dc.baseSideAngle - 0.36 + 0.96 * easeInOutQuad(dtNorm);
        const rad = dc.distScale * (dtNorm > 0.60 ? 0.84 : 0.98);
        const height = dtNorm > 0.60 ? 1.18 : 1.40 - 0.12 * Math.sin(dtNorm * Math.PI);
        this.camera.position.set(
          arenaMid.x + Math.cos(ang) * rad,
          height,
          arenaMid.z + Math.sin(ang) * rad
        );
        this.controls.target.set(
          arenaMid.x + dc.fx * 0.14 * dtNorm,
          0.54,
          arenaMid.z + dc.fz * 0.14 * dtNorm
        );
        targetFov = this.baseFov - (dtNorm > 0.58 ? 9.0 : 6.0);
      } else {
        const ct = easeInOutQuad((p - 0.88) / 0.12);
        const endAng = dc.baseSideAngle + 0.60;
        const endCam = new THREE.Vector3(
          arenaMid.x + Math.cos(endAng) * dc.distScale * 0.84,
          1.18,
          arenaMid.z + Math.sin(endAng) * dc.distScale * 0.84
        );
        this.camera.position.lerpVectors(endCam, anim.savedCamPos, ct);
        this.controls.target.lerpVectors(dc.duelTarget, anim.savedTarget, ct);
        targetFov = this.baseFov - 6.0 * (1 - ct);
      }
    } else if (prof === 'duel_director') {
      const dc = anim.duelCam;
      if (p < 0.18) {
        const ct = easeOutCubic(p / 0.18);
        this.camera.position.lerpVectors(anim.savedCamPos, dc.duelCamPos, ct);
        this.controls.target.lerpVectors(anim.savedTarget, dc.duelTarget, ct);
        targetFov = this.baseFov - 5.0 * ct;
      } else if (p < 0.52) {
        // Dynamic orbital spar camera circling across the duel axis
        const ot = (p - 0.18) / 0.34;
        const ang = dc.baseSideAngle - 0.28 + 0.56 * ot;
        const rad = dc.distScale * (1.0 - 0.08 * Math.sin(ot * Math.PI));
        this.camera.position.set(
          anim.capW.x + Math.cos(ang) * rad,
          1.46 - 0.14 * Math.sin(ot * Math.PI),
          anim.capW.z + Math.sin(ang) * rad
        );
        this.controls.target.set(anim.capW.x, 0.56, anim.capW.z);
        targetFov = this.baseFov - 5.5;
      } else if (p < 0.80) {
        // Low-angle hero finisher with dramatic tight FOV
        const ft = easeInOutQuad((p - 0.52) / 0.28);
        const ang = dc.baseSideAngle + 0.28 + 0.24 * ft;
        const rad = dc.distScale * (0.95 - 0.10 * ft);
        this.camera.position.set(
          anim.capW.x + Math.cos(ang) * rad,
          1.46 - 0.24 * ft,
          anim.capW.z + Math.sin(ang) * rad
        );
        this.controls.target.set(anim.capW.x + dc.fx * 0.18 * ft, 0.52, anim.capW.z + dc.fz * 0.18 * ft);
        targetFov = this.baseFov - 5.5 - 3.0 * Math.sin(ft * Math.PI);
      } else if (anim.isCheck && anim.checkCam) {
        const curCam = new THREE.Vector3(
          anim.capW.x + Math.cos(dc.baseSideAngle + 0.52) * dc.distScale * 0.85,
          1.22,
          anim.capW.z + Math.sin(dc.baseSideAngle + 0.52) * dc.distScale * 0.85
        );
        if (p < 0.91) {
          const wt = easeOutCubic((p - 0.80) / 0.11);
          this.camera.position.lerpVectors(curCam, anim.checkCam.camPos, wt);
          this.controls.target.lerpVectors(dc.duelTarget, anim.checkCam.target, wt);
          targetFov = this.baseFov - 4.0;
        } else {
          const bt = easeInOutQuad((p - 0.91) / 0.09);
          this.camera.position.lerpVectors(anim.checkCam.camPos, anim.savedCamPos, bt);
          this.controls.target.lerpVectors(anim.checkCam.target, anim.savedTarget, bt);
          targetFov = this.baseFov - 4.0 * (1 - bt);
        }
      } else {
        const ct = easeInOutQuad((p - 0.80) / 0.20);
        const endAng = dc.baseSideAngle + 0.52;
        const endCam = new THREE.Vector3(
          anim.capW.x + Math.cos(endAng) * dc.distScale * 0.85,
          1.22,
          anim.capW.z + Math.sin(endAng) * dc.distScale * 0.85
        );
        this.camera.position.lerpVectors(endCam, anim.savedCamPos, ct);
        this.controls.target.lerpVectors(dc.duelTarget, anim.savedTarget, ct);
        targetFov = this.baseFov - 5.5 * (1 - ct);
      }
    } else if (prof === 'en_passant_ambush') {
      const ep = anim.epCam;
      if (p < 0.22) {
        const ct = easeOutCubic(p / 0.22);
        this.camera.position.lerpVectors(anim.savedCamPos, ep.camPos, ct);
        this.controls.target.lerpVectors(anim.savedTarget, ep.target, ct);
        targetFov = this.baseFov - 3.5 * ct;
      } else if (p < 0.78) {
        // Flank parallel tracking pan across passing lanes
        const tt = (p - 0.22) / 0.56;
        const sweep = (tt - 0.25) * 1.45;
        this.camera.position.set(
          ep.camPos.x + ep.fx * sweep,
          ep.camPos.y,
          ep.camPos.z + ep.fz * sweep
        );
        this.controls.target.set(
          ep.target.x + ep.fx * sweep * 0.7,
          0.52,
          ep.target.z + ep.fz * sweep * 0.7
        );
        targetFov = this.baseFov - 4.0;
      } else {
        const ct = easeInOutQuad((p - 0.78) / 0.22);
        const endCam = new THREE.Vector3(ep.camPos.x + ep.fx * 1.08, ep.camPos.y, ep.camPos.z + ep.fz * 1.08);
        const endTarget = new THREE.Vector3(ep.target.x + ep.fx * 0.76, 0.52, ep.target.z + ep.fz * 0.76);
        this.camera.position.lerpVectors(endCam, anim.savedCamPos, ct);
        this.controls.target.lerpVectors(endTarget, anim.savedTarget, ct);
        targetFov = this.baseFov - 4.0 * (1 - ct);
      }
    } else if (prof === 'check_whip') {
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

  runWarriorDuelSequence({
    attStartPos,
    arenaCenter,
    finalLandPos,
    defenderMesh,
    defenderColor,
    fx,
    fz,
    sx,
    sz,
    dp,
    stepDt,
    moveMode,
    isRoyalFinisher,
    anim,
  }) {
    const atkScreenDir = this.getScreenDir(fx, fz);
    const attMesh = anim.attackerMesh;
    const attBB = attMesh.userData.billboardGroup;
    const attArm = attMesh.userData.swordArm;
    const attShieldArm = attMesh.userData.shieldArm;
    const attTrail = attMesh.userData.weaponTrail;

    // Close enough for 3D weapons & shields to physically cross at the center spark zone without card clipping!
    const readyDist = 0.78;
    const atkReadyX = arenaCenter.x - fx * readyDist;
    const atkReadyZ = arenaCenter.z - fz * readyDist;
    const defReadyX = arenaCenter.x + fx * readyDist;
    const defReadyZ = arenaCenter.z + fz * readyDist;

    if (dp >= 0.10 && dp < 0.90) {
      this.setGroundCombatMode(attMesh, true, atkScreenDir);
      if (defenderMesh) this.setGroundCombatMode(defenderMesh, true, -atkScreenDir);
    } else {
      this.setGroundCombatMode(attMesh, false, atkScreenDir);
    }

    if (dp < 0.18) {
      // Beat 1: Sprint onto arena & square up in low martial stance
      const t = easeOutCubic(dp / 0.18);
      attMesh.position.set(
        attStartPos.x + (atkReadyX - attStartPos.x) * t,
        0.02 + Math.abs(Math.sin(dp * Math.PI * 8)) * 0.075,
        attStartPos.z + (atkReadyZ - attStartPos.z) * t
      );
      attBB.rotation.z = -0.15 * atkScreenDir * t;
      if (attArm) attArm.rotation.set(-0.25 * t, 0.35 * atkScreenDir * t, 0.65 * atkScreenDir * t);
      if (attTrail) attTrail.visible = false;
      this.deformWarriorMesh(attMesh, moveMode, dp * Math.PI * 8, atkScreenDir, 1.15);
    } else if (dp < 0.36) {
      // Beat 2: Diagonal Overhead Strike -> Crossed Blade-Lock Sparks at Center
      const t = (dp - 0.18) / 0.18;
      const strike = Math.sin(t * Math.PI);
      attMesh.position.set(
        atkReadyX + fx * 0.20 * strike + sx * 0.10 * strike,
        0.02 + strike * 0.045,
        atkReadyZ + fz * 0.20 * strike + sz * 0.10 * strike
      );
      attBB.rotation.z = -0.18 * atkScreenDir * strike;
      if (attArm) {
        attArm.rotation.set(
          -0.68 * strike,
          (0.65 - 1.35 * t) * atkScreenDir,
          (1.05 - 2.45 * t) * atkScreenDir
        );
      }
      if (attShieldArm) attShieldArm.position.z = 0.16;
      if (attTrail) {
        attTrail.visible = t > 0.15 && t < 0.85;
        attMesh.userData.trailMat.opacity = strike * 0.24;
      }
      this.deformWarriorMesh(attMesh, 'swing', t * Math.PI, atkScreenDir, strike * 1.25);

      if (!anim.clash1Triggered && dp >= 0.24) {
        anim.clash1Triggered = true;
        anim.hitstopTimer = 0.045;
        this.spawnClash3D(arenaCenter.x + fx * 0.10, arenaCenter.z + fz * 0.10, anim.ev.attacker_color, false, 'light');
        this.spawnShieldFlash(arenaCenter.x + fx * 0.38, 0.72, arenaCenter.z + fz * 0.38, 0x93c5fd);
        this.spawnDust3D(atkReadyX, atkReadyZ, 4, 0.32);
        if (anim.onImpact) anim.onImpact('clash1');
      }
      if (dp >= 0.24 && dp <= 0.31) {
        anim.bindSparkAccum += stepDt;
        if (anim.bindSparkAccum >= 0.032) {
          anim.bindSparkAccum = 0;
          this.spawnBladeBindSparks(arenaCenter.x + fx * 0.08, arenaCenter.z + fz * 0.08, 3);
        }
      }
    } else if (dp < 0.54) {
      // Beat 3: Defender Riposte -> Attacker drops into Guard Crouch, Deflects & Skids Back
      const t = (dp - 0.36) / 0.18;
      const weave = Math.sin(t * Math.PI);
      attMesh.position.set(
        atkReadyX - fx * 0.14 * weave - sx * 0.14 * weave,
        0.02,
        atkReadyZ - fz * 0.14 * weave - sz * 0.14 * weave
      );
      attMesh.scale.set(1 + 0.07 * weave, 1 - 0.15 * weave, 1);
      attBB.rotation.z = 0.14 * atkScreenDir * weave;
      if (attArm) attArm.rotation.set(-0.20, 0.25 * atkScreenDir, 0.90 * atkScreenDir * weave);
      if (attShieldArm) {
        attShieldArm.position.x = (0.20 + 0.08 * weave) * atkScreenDir;
        attShieldArm.position.z = 0.25;
        attShieldArm.rotation.y = -0.25 * atkScreenDir * weave;
      }
      if (attTrail) attTrail.visible = false;
      this.deformWarriorMesh(attMesh, 'guard', t * Math.PI, atkScreenDir, weave * 1.15);

      if (!anim.clash2Triggered && dp >= 0.43) {
        anim.clash2Triggered = true;
        anim.hitstopTimer = 0.045;
        this.spawnClash3D(arenaCenter.x - fx * 0.10, arenaCenter.z - fz * 0.10, defenderColor || anim.ev.attacker_color, false, 'light');
        this.spawnShieldFlash(arenaCenter.x - fx * 0.38, 0.66, arenaCenter.z - fz * 0.38, 0xffd700);
        this.spawnDust3D(atkReadyX - fx * 0.14, atkReadyZ - fz * 0.14, 4, 0.32);
        if (anim.onImpact) anim.onImpact('clash2');
      }
      if (dp >= 0.42 && dp <= 0.48) {
        anim.bindSparkAccum += stepDt;
        if (anim.bindSparkAccum >= 0.032) {
          anim.bindSparkAccum = 0;
          this.spawnBladeBindSparks(arenaCenter.x - fx * 0.12, arenaCenter.z - fz * 0.12, 3);
        }
      }
    } else if (dp < 0.76) {
      // Beat 4: Shield Bash Guard-Break -> Bullet-Time Full-Body Finisher!
      const t = easeOutCubic((dp - 0.54) / 0.22);
      const lunge = Math.sin(t * Math.PI);
      attMesh.position.set(
        atkReadyX + fx * 0.26 * lunge,
        0.02 + lunge * 0.14,
        atkReadyZ + fz * 0.26 * lunge
      );
      attMesh.scale.setScalar(1 + 0.08 * lunge);
      attBB.rotation.z = -0.24 * atkScreenDir * lunge;
      if (attArm) {
        attArm.rotation.set(
          -0.82 * lunge,
          (0.85 - 1.75 * t) * atkScreenDir,
          (1.30 - 3.10 * t) * atkScreenDir
        );
      }
      if (attShieldArm) {
        attShieldArm.position.x = (0.14 + 0.16 * (1 - t)) * atkScreenDir;
        attShieldArm.rotation.y = 0.35 * atkScreenDir;
      }
      if (attTrail) {
        attTrail.visible = t > 0.14;
        attMesh.userData.trailMat.opacity = Math.max(0.10, lunge * 0.28);
      }
      this.deformWarriorMesh(attMesh, 'swing', t * Math.PI, atkScreenDir, lunge * 1.48);

      if (!anim.guardBreakTriggered && dp >= 0.57) {
        anim.guardBreakTriggered = true;
        this.spawnShieldFlash(arenaCenter.x + fx * 0.34, 0.68, arenaCenter.z + fz * 0.34, 0xff6b35);
        this.spawnDust3D(atkReadyX, atkReadyZ, 4, 0.30);
      }

      if (!anim.finisherTriggered && dp >= 0.65) {
        anim.finisherTriggered = true;
        anim.hitstopTimer = isRoyalFinisher ? 0.11 : 0.085;
        this.spawnClash3D(arenaCenter.x + fx * 0.22, arenaCenter.z + fz * 0.22, anim.ev.attacker_color, isRoyalFinisher || anim.isReveal, 'heavy');
        if (isRoyalFinisher) {
          this.spawnCheckThreatPulse(arenaCenter.x, arenaCenter.z, true);
        }
        if (anim.onImpact) anim.onImpact('finisher');
      }
    } else {
      // Beat 5: Victor steps cleanly onto final tile & remounts plinth
      const stepT = easeInOutQuad(Math.min(1, (dp - 0.76) / 0.16));
      attMesh.position.set(
        atkReadyX + (finalLandPos.x - atkReadyX) * stepT,
        0.02 + Math.sin(stepT * Math.PI) * 0.045,
        atkReadyZ + (finalLandPos.z - atkReadyZ) * stepT
      );
      attBB.rotation.z = 0;
      if (attArm) attArm.rotation.set(0, 0, -0.32 * atkScreenDir);
      if (attTrail) attTrail.visible = false;
      attMesh.scale.setScalar(1.0);
      this.deformWarriorMesh(attMesh, stepT < 1 ? 'march' : 'idle', stepT * Math.PI * 2, atkScreenDir, 0.8);
    }

    if (defenderMesh) {
      this.orientStandeeForCombat(attMesh, defenderMesh.position, 0.48);
      this.orientStandeeForCombat(defenderMesh, attMesh.position, 0.48);

      const defBB = defenderMesh.userData.billboardGroup;
      const defArm = defenderMesh.userData.swordArm;
      const defShieldArm = defenderMesh.userData.shieldArm;
      const defTrail = defenderMesh.userData.weaponTrail;

      if (dp < 0.18) {
        const t = easeOutCubic(dp / 0.18);
        defenderMesh.position.set(
          arenaCenter.x + (defReadyX - arenaCenter.x) * t,
          0.02,
          arenaCenter.z + (defReadyZ - arenaCenter.z) * t
        );
        this.deformWarriorMesh(defenderMesh, 'guard', this.elapsedTotal * 2.5, -atkScreenDir, 0.90);
      } else if (dp < 0.36) {
        const t = (dp - 0.18) / 0.18;
        const rec = Math.sin(t * Math.PI);
        defenderMesh.position.set(
          defReadyX + fx * 0.15 * rec + sx * 0.07 * rec,
          0.02,
          defReadyZ + fz * 0.15 * rec + sz * 0.07 * rec
        );
        defBB.rotation.z = -0.14 * atkScreenDir * rec;
        if (defArm) defArm.rotation.set(-0.42 * rec, -0.35 * atkScreenDir * rec, 0.78 * atkScreenDir * rec);
        if (defShieldArm) {
          defShieldArm.position.z = 0.25;
          defShieldArm.rotation.y = 0.25 * atkScreenDir * rec;
        }
        if (defTrail) defTrail.visible = false;
        this.deformWarriorMesh(defenderMesh, 'guard', t * Math.PI, -atkScreenDir, 1.18);
      } else if (dp < 0.54) {
        // Furious Horizontal Riposte Slash
        const t = (dp - 0.36) / 0.18;
        const ctr = Math.sin(t * Math.PI);
        defenderMesh.position.set(
          defReadyX - fx * 0.18 * ctr - sx * 0.09 * ctr,
          0.02 + ctr * 0.05,
          defReadyZ - fz * 0.18 * ctr - sz * 0.09 * ctr
        );
        defBB.rotation.z = 0.20 * atkScreenDir * ctr;
        if (defArm) {
          defArm.rotation.set(
            -0.55 * ctr,
            (-0.75 + 1.45 * t) * (-atkScreenDir),
            (-1.05 + 2.55 * t) * atkScreenDir
          );
        }
        if (defTrail) {
          defTrail.visible = t > 0.16 && t < 0.85;
          defenderMesh.userData.trailMat.opacity = ctr * 0.24;
        }
        this.deformWarriorMesh(defenderMesh, 'swing', t * Math.PI, -atkScreenDir, ctr * 1.22);
      } else if (dp < 0.65) {
        const bt = (dp - 0.54) / 0.11;
        defenderMesh.position.set(defReadyX + fx * 0.12 * bt, 0.02, defReadyZ + fz * 0.12 * bt);
        defBB.rotation.z = -0.18 * atkScreenDir * bt;
        if (defArm) defArm.rotation.set(0.15, 0, 0.55 * atkScreenDir);
        if (defTrail) defTrail.visible = false;
        this.deformWarriorMesh(defenderMesh, 'hit', bt * Math.PI, -atkScreenDir, 0.90);
      } else if (dp < 0.82) {
        const ft = easeOutCubic((dp - 0.65) / 0.17);
        if (!anim.disarmTriggered && dp >= 0.67) {
          anim.disarmTriggered = true;
          if (defArm) defArm.visible = false;
          if (defShieldArm) defShieldArm.visible = false;
          this.spawnDroppedGear(
            defenderMesh.position.x,
            defenderMesh.position.z,
            fx,
            fz,
            defenderColor === 'white'
          );
          if (isRoyalFinisher && !anim.crownDropped) {
            anim.crownDropped = true;
            this.spawnDroppedCrown(defenderMesh.position.x, defenderMesh.position.z, fx, fz);
          }
        }
        defenderMesh.position.set(
          defReadyX + fx * 0.46 * ft,
          0.02 + (ft < 0.35 ? Math.sin((ft / 0.35) * Math.PI) * 0.09 : 0),
          defReadyZ + fz * 0.46 * ft
        );
        this.deformWarriorMesh(defenderMesh, ft < 0.52 ? 'stagger' : 'collapse', ft * Math.PI * 1.4, -atkScreenDir, 1.40);
        defBB.rotation.z = -1.52 * atkScreenDir * ft;
        defBB.rotation.x = -0.44 * ft;
        defenderMesh.userData.shadowDisc.scale.setScalar(1 + 0.45 * ft);

        if (!anim.fallDustTriggered && dp >= 0.75) {
          anim.fallDustTriggered = true;
          this.spawnDust3D(defenderMesh.position.x, defenderMesh.position.z, 10, 0.46);
          this.spawnDissolveEmbers(defenderMesh.position.x, defenderMesh.position.z, defenderColor === 'white');
        }
      } else if (dp < 0.93) {
        const fadeT = (dp - 0.82) / 0.11;
        defBB.rotation.z = -1.52 * atkScreenDir;
        defBB.rotation.x = -0.44;
        this.setStandeeOpacity(defenderMesh, 1.0 - fadeT);
        defenderMesh.position.y = 0.02 - 0.04 * fadeT;
      } else {
        defenderMesh.visible = false;
      }
    }
  }

  updateAnimation(dt) {
    // Ambient floating golden embers + warm center glow flicker
    this.centerGlow.intensity = 0.52 + Math.sin(this.elapsedTotal * 3.1) * 0.08;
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
        mesh.userData.hqHalo.position.y = 1.30 + Math.sin(this.elapsedTotal * 3.2) * 0.04;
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

      // Event-matched Cinematic Slo-Mo curves
      if (anim.isCheckmate && anim.checkKingMesh) {
        const kStart = anim.isCapture ? 0.26 : 0.14;
        const kNorm = (preP - kStart) / (1 - kStart);
        if (kNorm >= 0.20 && kNorm <= 0.31) timeScale = 0.44;
        else if (kNorm >= 0.39 && kNorm <= 0.49) timeScale = 0.44;
        else if (kNorm >= 0.58 && kNorm <= 0.82) timeScale = 0.20;
      } else if (anim.isEnPassant) {
        if (preP >= 0.36 && preP <= 0.56) timeScale = 0.34;
      } else if (anim.isCapture) {
        if (preP >= 0.22 && preP <= 0.31) {
          timeScale = 0.45; // Clash 1 shield block slo-mo
        } else if (preP >= 0.40 && preP <= 0.49) {
          timeScale = 0.45; // Riposte parry slo-mo
        } else if (preP >= 0.59 && preP <= 0.78) {
          timeScale = 0.22; // Bullet-time decisive strike & disarm collapse!
        }
      } else if (anim.isReveal && preP >= 0.44 && preP <= 0.66) {
        timeScale = 0.34;
      }

      let stepDt = dt * timeScale;
      if (anim.hitstopTimer > 0) {
        anim.hitstopTimer = Math.max(0, anim.hitstopTimer - dt);
        stepDt = dt * 0.07;
      }
      vfxDt = stepDt;
      anim.elapsed += stepDt;
      const p = Math.min(1, anim.elapsed / anim.duration);

      if ((anim.isCapture || anim.isReveal || anim.isEnPassant || anim.isCheckmate) && this.duelVignette && p >= 0.88) {
        this.duelVignette.classList.remove('active');
      }

      anim.dustAccum += stepDt;
      if (anim.dustAccum >= 0.055 && p < 0.82) {
        anim.dustAccum = 0;
        this.spawnDust3D(anim.attackerMesh.position.x, anim.attackerMesh.position.z, 1);
      }

      const moveMode = this.getMoveAnimMode(anim.ev.attacker_start_type);
      const screenDir = this.getScreenDir(anim.dx, anim.dz);

      // Apply event-distinct camera choreography
      this.applyEventCamera(anim, p);

      // Isolate ONLY the two combatants on stage during capture / en passant / checkmate duels
      if (anim.isCheckmate && anim.checkKingMesh) {
        const focusAmount =
          p < 0.12
            ? easeOutCubic(p / 0.12)
            : p > 0.88
              ? Math.max(0, 1 - easeInOutQuad((p - 0.88) / 0.12))
              : 1.0;
        this.setCombatStageFocus(focusAmount, anim.checkKingW);
      } else if (anim.isCapture || anim.isEnPassant) {
        const focusEnd = anim.isCheck ? 0.78 : 0.84;
        const focusAmount =
          p < 0.14
            ? easeOutCubic(p / 0.14)
            : p > focusEnd
              ? Math.max(0, 1 - easeInOutQuad((p - focusEnd) / Math.min(0.16, 1 - focusEnd)))
              : 1.0;
        this.setCombatStageFocus(focusAmount, anim.capW);
      } else {
        this.dragActive = null;
    this.dragCandidate = null;
    if (this.dragHoverRing) this.dragHoverRing.visible = false;
    this.setCombatStageFocus(0, null);
      }

      if (anim.isCheckmate && anim.checkKingMesh) {
        // Epic Royal Checkmate Final Duel: Attacker (after optional capture guard clear) vs. Enemy King!
        const dc = anim.duelCam;
        const kingVictimColor = anim.ev.attacker_color === 'white' ? 'black' : 'white';
        const kingStart = anim.isCapture ? 0.26 : 0.14;

        if (p < kingStart) {
          // Opening charge onto mating square (and swift elimination of any defending capture blocker)
          const t = easeOutCubic(p / kingStart);
          const midTarget = anim.isCapture ? anim.capW : anim.toW;
          anim.attackerMesh.position.set(
            anim.fromW.x + (midTarget.x - anim.fromW.x) * t,
            0.03 + Math.sin(t * Math.PI) * 0.22,
            anim.fromW.z + (midTarget.z - anim.fromW.z) * t
          );
          this.deformWarriorMesh(anim.attackerMesh, moveMode, t * Math.PI * 3, screenDir, 1.2);
          this.orientStandeeTowardCamera(anim.attackerMesh);
          this.orientStandeeTowardCamera(anim.checkKingMesh);

          if (anim.defenderMesh && !anim.capGuardFallen && p >= 0.16) {
            anim.capGuardFallen = true;
            this.spawnClash3D(anim.capW.x, anim.capW.z, anim.ev.attacker_color, false, 'light');
            this.spawnDroppedGear(anim.capW.x, anim.capW.z, dc.fx, dc.fz, anim.ev.captured_color === 'white');
            this.spawnDust3D(anim.capW.x, anim.capW.z, 6, 0.35);
          }
          if (anim.defenderMesh && p >= 0.16) {
            const ct = Math.min(1, (p - 0.16) / 0.10);
            anim.defenderMesh.userData.billboardGroup.rotation.z = -1.45 * screenDir * ct;
            this.setStandeeOpacity(anim.defenderMesh, 1 - ct);
          }
        } else {
          if (anim.defenderMesh) anim.defenderMesh.visible = false;

          if (anim.isReveal && !anim.morphedQueen) {
            anim.morphedQueen = true;
            this.spawnReveal3D(anim.attackerMesh.position.x, anim.attackerMesh.position.z);
            const curPos = anim.attackerMesh.position.clone();
            this.vfxGroup.remove(anim.attackerMesh);
            const queenMesh = this.createWarriorStandee(anim.ev.attacker_color, 'queen', false);
            queenMesh.position.copy(curPos);
            this.vfxGroup.add(queenMesh);
            anim.attackerMesh = queenMesh;
          } else if (anim.isPromotion && !anim.morphedPromo) {
            anim.morphedPromo = true;
            this.spawnReveal3D(anim.attackerMesh.position.x, anim.attackerMesh.position.z);
            const curPos = anim.attackerMesh.position.clone();
            this.vfxGroup.remove(anim.attackerMesh);
            const promoMesh = this.createWarriorStandee(anim.ev.attacker_color, anim.ev.promotion_choice, false);
            promoMesh.position.copy(curPos);
            this.vfxGroup.add(promoMesh);
            anim.attackerMesh = promoMesh;
          }

          const dp = Math.min(1, (p - kingStart) / (1 - kingStart));
          this.runWarriorDuelSequence({
            attStartPos: anim.isCapture ? anim.capW : anim.toW,
            arenaCenter: anim.checkKingW,
            finalLandPos: anim.toW,
            defenderMesh: anim.checkKingMesh,
            defenderColor: kingVictimColor,
            fx: dc.fx,
            fz: dc.fz,
            sx: dc.sx,
            sz: dc.sz,
            dp,
            stepDt,
            moveMode,
            isRoyalFinisher: true,
            anim,
          });
        }
      } else if (anim.isEnPassant) {
        // Flank Pass-By Ambush Choreography
        const len = Math.hypot(anim.dx, anim.dz) || 1;
        const fx = anim.dx / len;
        const fz = anim.dz / len;
        const atkScreenDir = this.getScreenDir(fx, fz);
        const attBB = anim.attackerMesh.userData.billboardGroup;
        const attArm = anim.attackerMesh.userData.swordArm;
        const attTrail = anim.attackerMesh.userData.weaponTrail;

        if (p >= 0.10 && p < 0.86) {
          this.setGroundCombatMode(anim.attackerMesh, true, atkScreenDir);
          if (anim.defenderMesh) this.setGroundCombatMode(anim.defenderMesh, true, -atkScreenDir);
        } else {
          this.setGroundCombatMode(anim.attackerMesh, false, atkScreenDir);
        }

        const sprintT = easeInOutQuad(Math.min(1, p / 0.72));
        anim.attackerMesh.position.set(
          anim.fromW.x + anim.dx * sprintT,
          0.02 + Math.abs(Math.sin(sprintT * Math.PI * 5)) * 0.075,
          anim.fromW.z + anim.dz * sprintT
        );
        attBB.rotation.z = -0.14 * atkScreenDir * Math.sin(sprintT * Math.PI);
        this.orientStandeeForCombat(anim.attackerMesh, anim.defenderMesh ? anim.defenderMesh.position : null, 0.38);

        if (p >= 0.34 && p <= 0.56) {
          const st = (p - 0.34) / 0.22;
          const strike = Math.sin(st * Math.PI);
          attArm.rotation.z = (1.1 - 2.65 * st) * atkScreenDir;
          if (attTrail) {
            attTrail.visible = true;
            anim.attackerMesh.userData.trailMat.opacity = strike * 0.25;
          }
          this.deformWarriorMesh(anim.attackerMesh, 'swing', st * Math.PI, atkScreenDir, strike * 1.25);
          if (!anim.finisherTriggered && p >= 0.44) {
            anim.finisherTriggered = true;
            anim.hitstopTimer = 0.07;
            this.spawnClash3D(anim.capW.x, anim.capW.z, anim.ev.attacker_color, false, 'heavy');
            this.spawnCallout(anim.capW.x, 1.62, anim.capW.z, 'EN PASSANT!', '#ffd84d');
            this.spawnDroppedGear(anim.capW.x, anim.capW.z, fx, fz, anim.ev.captured_color === 'white');
            if (anim.onImpact) anim.onImpact('finisher');
          }
        } else {
          if (attTrail) attTrail.visible = false;
          this.deformWarriorMesh(anim.attackerMesh, p < 0.72 ? 'march' : 'idle', sprintT * Math.PI * 5, atkScreenDir, 1.0);
        }

        if (anim.defenderMesh) {
          this.orientStandeeTowardCamera(anim.defenderMesh);
          const defBB = anim.defenderMesh.userData.billboardGroup;
          if (p < 0.44) {
            this.deformWarriorMesh(anim.defenderMesh, 'guard', this.elapsedTotal * 3.0, -atkScreenDir, 0.75);
          } else if (p < 0.72) {
            const ft = easeOutCubic((p - 0.44) / 0.28);
            anim.defenderMesh.position.set(
              anim.capW.x - fx * 0.28 * ft,
              0.02 + Math.sin(ft * Math.PI * 0.5) * 0.06,
              anim.capW.z - fz * 0.28 * ft
            );
            defBB.rotation.z = -1.48 * atkScreenDir * ft;
            defBB.rotation.x = -0.38 * ft;
            this.deformWarriorMesh(anim.defenderMesh, 'collapse', ft * Math.PI, -atkScreenDir, 1.25);
            if (!anim.fallDustTriggered && p >= 0.62) {
              anim.fallDustTriggered = true;
              this.spawnDust3D(anim.defenderMesh.position.x, anim.defenderMesh.position.z, 8, 0.45);
              this.spawnDissolveEmbers(anim.defenderMesh.position.x, anim.defenderMesh.position.z, anim.ev.captured_color === 'white');
            }
          } else if (p < 0.88) {
            const fadeT = (p - 0.72) / 0.16;
            this.setStandeeOpacity(anim.defenderMesh, 1 - fadeT);
          } else {
            anim.defenderMesh.visible = false;
          }
        }
      } else if (anim.isCapture) {
        // Unified 5-Beat Non-Overlapping On-Ground Martial Duel with Crossed Blade-Bind Sparks
        const dc = anim.duelCam;
        const atkScreenDir = this.getScreenDir(dc.fx, dc.fz);
        if (anim.isReveal && !anim.morphedQueen && p >= 0.54) {
          anim.morphedQueen = true;
          this.spawnReveal3D(anim.attackerMesh.position.x, anim.attackerMesh.position.z);
          const curPos = anim.attackerMesh.position.clone();
          this.vfxGroup.remove(anim.attackerMesh);
          const queenMesh = this.createWarriorStandee(anim.ev.attacker_color, 'queen', false);
          queenMesh.position.copy(curPos);
          this.setGroundCombatMode(queenMesh, true, atkScreenDir);
          this.orientStandeeTowardCamera(queenMesh);
          this.vfxGroup.add(queenMesh);
          anim.attackerMesh = queenMesh;
        }
        this.runWarriorDuelSequence({
          attStartPos: anim.fromW,
          arenaCenter: anim.capW,
          finalLandPos: anim.toW,
          defenderMesh: anim.defenderMesh,
          defenderColor: anim.ev.captured_color || anim.ev.attacker_color,
          fx: dc.fx,
          fz: dc.fz,
          sx: dc.sx,
          sz: dc.sz,
          dp: p,
          stepDt,
          moveMode,
          isRoyalFinisher: false,
          anim,
        });
        if (anim.isCheck && anim.checkKingW && !anim.checkTriggered && p >= 0.82) {
          anim.checkTriggered = true;
          this.spawnCheckThreatPulse(anim.checkKingW.x, anim.checkKingW.z, anim.isCheckmate);
        }
      } else if (anim.isReveal) {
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
          this.vfxGroup.remove(anim.attackerMesh);
          const queenMesh = this.createWarriorStandee(anim.ev.attacker_color, 'queen', false);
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
        if (moveP > 0.0 && moveP < 1.0) {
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
          this.vfxGroup.remove(anim.attackerMesh);
          const promoMesh = this.createWarriorStandee(anim.ev.attacker_color, anim.ev.promotion_choice, false);
          promoMesh.position.copy(curPos);
          this.orientStandeeTowardCamera(promoMesh);
          this.vfxGroup.add(promoMesh);
          anim.attackerMesh = promoMesh;
        }
      }

      if (!anim.isCapture && !anim.isCheckmate && !anim.isEnPassant) {
        this.orientStandeeTowardCamera(anim.attackerMesh);
      }

      if (anim.rookMesh && anim.rookFromW && anim.rookToW) {
        const rt = easeInOutQuad(Math.max(0, Math.min(1, (p - 0.08) / 0.78)));
        const rookScreenDir = this.getScreenDir(anim.rookToW.x - anim.rookFromW.x, anim.rookToW.z - anim.rookFromW.z);
        anim.rookMesh.position.x = anim.rookFromW.x + (anim.rookToW.x - anim.rookFromW.x) * rt;
        anim.rookMesh.position.z = anim.rookFromW.z + (anim.rookToW.z - anim.rookFromW.z) * rt;
        anim.rookMesh.position.y = 0.03 + Math.abs(Math.sin(rt * Math.PI * 3)) * 0.065;
        this.orientStandeeTowardCamera(anim.rookMesh);
        this.deformWarriorMesh(anim.rookMesh, rt > 0 && rt < 1 ? 'stomp' : 'idle', rt * Math.PI * 3, rookScreenDir, 1.05);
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
        this.dragActive = null;
    this.dragCandidate = null;
    if (this.dragHoverRing) this.dragHoverRing.visible = false;
    this.setCombatStageFocus(0, null);
        if (this.duelVignette) this.duelVignette.classList.remove('active');
        this.controls.enabled = false;
        this.cameraNudgeTarget.set(0, 0, 0);
        this.vfxGroup.remove(anim.attackerMesh);
        if (anim.defenderMesh) this.vfxGroup.remove(anim.defenderMesh);
        if (anim.checkKingMesh) this.vfxGroup.remove(anim.checkKingMesh);
        if (anim.rookMesh) this.vfxGroup.remove(anim.rookMesh);
        const cb = anim.onComplete;
        this.activeAnim = null;
        if (cb) cb();
      }
    } else {
      this.cameraNudgeTarget.set(0, 0, 0);
    }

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
      sw.mesh.material.opacity = (sw.life / sw.maxLife) * 0.9;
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
      const sx = (Math.random() - 0.5) * this.shakeIntensity;
      const sy = (Math.random() - 0.5) * this.shakeIntensity;
      this.controls.target.set(baseTarget.x + sx, baseTarget.y + sy, baseTarget.z);
    } else if (!inCinematicZoom) {
      this.controls.target.copy(baseTarget);
    }
  }

  animateLoop() {
    requestAnimationFrame(() => this.animateLoop());
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;
    this.elapsedTotal += dt;

    this.updateAnimation(dt);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
