/**
 * Photorealistic 3D Warrior Battle Arena for Hidden Queen Chess (Three.js).
 * Combines high-resolution photorealistic medieval warrior miniatures standing
 * on sculpted 3D chess pedestals (with unmistakable chess piece medallions & silhouettes),
 * procedural chiseled stone/wood 3D board textures with PCF soft shadows,
 * OrbitControls, realistic marching/leaping physics, and 3D sword-clash combat VFX.
 */
import * as THREE from 'three';
import { OrbitControls } from '/static/vendor/OrbitControls.js';

const THEME_PALETTES = {
  battleground: {
    name: 'Stone',
    lightHex: '#b8ab92',
    darkHex: '#434a54',
    frameHex: '#201c18',
    trimHex: '#8a7452',
    bg: 0x12151c,
    roughness: 0.82,
    grain: 24,
  },
  ocean: {
    name: 'Ocean',
    lightHex: '#82a7c7',
    darkHex: '#467096',
    frameHex: '#1b2433',
    trimHex: '#597899',
    bg: 0x0f1621,
    roughness: 0.48,
    grain: 14,
  },
  wood: {
    name: 'Wood',
    lightHex: '#e6cfa8',
    darkHex: '#96643c',
    frameHex: '#29180b',
    trimHex: '#8f653a',
    bg: 0x17110c,
    roughness: 0.56,
    grain: 20,
  },
  forest: {
    name: 'Forest',
    lightHex: '#dde2c0',
    darkHex: '#5d8242',
    frameHex: '#1a2419',
    trimHex: '#51703a',
    bg: 0x0f1710,
    roughness: 0.72,
    grain: 18,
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

function createProceduralTileTexture(baseHex, grainStrength = 20, isLight = true) {
  const size = 256;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  // Subtle stone/marble mottled variation
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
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
  }
  ctx.putImageData(img, 0, 0);

  // Faint weathered veins / battle scuffs
  ctx.strokeStyle = isLight ? 'rgba(40, 34, 26, 0.14)' : 'rgba(15, 18, 24, 0.28)';
  ctx.lineWidth = 1.4;
  for (let k = 0; k < 5; k++) {
    ctx.beginPath();
    let x = rand() * size;
    let y = rand() * size;
    ctx.moveTo(x, y);
    for (let s = 0; s < 3; s++) {
      x += (rand() - 0.5) * 70;
      y += (rand() - 0.5) * 70;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Chiseled tile bevel border
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.26)';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMedallionTexture(color, pieceType) {
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');

  const isWhite = color === 'white';
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fillStyle = isWhite ? '#f4eedf' : '#1b1e26';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = isWhite ? '#d4a638' : '#b8292f';
  ctx.stroke();

  ctx.fillStyle = isWhite ? '#231f1a' : '#f1d382';
  ctx.font = 'bold 74px "Segoe UI Symbol", "Noto Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(PIECE_GLYPHS[pieceType] || '♟', 64, 69);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Arena3D {
  constructor(containerEl, calloutLayerEl, callbacks) {
    this.container = containerEl;
    this.calloutLayer = calloutLayerEl;
    this.callbacks = callbacks;
    this.flipped = false;
    this.themeId = 'battleground';
    this.cameraPreset = 'battle';

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(THEME_PALETTES.battleground.bg);
    this.scene.fog = new THREE.FogExp2(THEME_PALETTES.battleground.bg, 0.018);

    const w = Math.max(1, containerEl.clientWidth);
    const h = Math.max(1, containerEl.clientHeight);
    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 60);
    this.camera.position.set(0, 8.2, 8.6);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    containerEl.appendChild(this.renderer.domElement);

    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.textureLoader = new THREE.TextureLoader();
    this.warriorTextures = new Map();
    this.medallionTextures = new Map();
    this.preloadWarriorTextures();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 6.2;
    this.controls.maxDistance = 16.5;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.target.set(0, 0.2, 0);

    this.setupLighting();
    this.buildBoard();

    this.pieceGroup = new THREE.Group();
    this.scene.add(this.pieceGroup);
    this.pieceMeshes = new Map();

    this.highlightGroup = new THREE.Group();
    this.scene.add(this.highlightGroup);
    this.hqPulseMeshes = [];

    this.vfxGroup = new THREE.Group();
    this.scene.add(this.vfxGroup);
    this.activeAnim = null;
    this.particles = [];
    this.slashes = [];
    this.shockwaves = [];
    this.callouts = [];
    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this.impactLight = new THREE.PointLight(0xffaa44, 0, 6.0);
    this.impactLight.position.set(0, 1.2, 0);
    this.scene.add(this.impactLight);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = null;
    this.bindPointerEvents();

    new ResizeObserver(() => this.handleResize()).observe(containerEl);

    this.lastFrameTime = performance.now();
    this.elapsedTotal = 0;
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
        this.medallionTextures.set(key, createMedallionTexture(c, t));
      }
    }
  }

  setupLighting() {
    const hemi = new THREE.HemisphereLight(0xd9e4f5, 0x3b3328, 0.85);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff1d6, 1.85);
    key.position.set(6, 12, 7.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 30;
    const d = 5.6;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x90b8ff, 0.72);
    rim.position.set(-7, 6, -8);
    this.scene.add(rim);
  }

  buildBoard() {
    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);

    const pal = THEME_PALETTES[this.themeId];
    this.frameMesh = new THREE.Mesh(
      new THREE.BoxGeometry(9.0, 0.38, 9.0),
      new THREE.MeshStandardMaterial({ color: pal.frameHex, roughness: 0.78, metalness: 0.22 })
    );
    this.frameMesh.position.y = -0.23;
    this.frameMesh.receiveShadow = true;
    this.boardGroup.add(this.frameMesh);

    this.trimMesh = new THREE.Mesh(
      new THREE.BoxGeometry(8.24, 0.09, 8.24),
      new THREE.MeshStandardMaterial({ color: pal.trimHex, roughness: 0.42, metalness: 0.68 })
    );
    this.trimMesh.position.y = -0.045;
    this.boardGroup.add(this.trimMesh);

    const lightTex = createProceduralTileTexture(pal.lightHex, pal.grain, true);
    const darkTex = createProceduralTileTexture(pal.darkHex, pal.grain, false);
    this.lightTileMat = new THREE.MeshStandardMaterial({
      map: lightTex,
      roughness: pal.roughness,
      metalness: 0.06,
    });
    this.darkTileMat = new THREE.MeshStandardMaterial({
      map: darkTex,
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

  buildCoordLabels() {
    if (this.coordGroup) this.boardGroup.remove(this.coordGroup);
    this.coordGroup = new THREE.Group();
    this.boardGroup.add(this.coordGroup);

    const makeTextPlane = (txt) => {
      const cv = document.createElement('canvas');
      cv.width = 64;
      cv.height = 64;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#d4c6a8';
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
      fm.position.set(i - 3.5, 0.045, this.flipped ? -4.24 : 4.24);
      this.coordGroup.add(fm);

      const rm = makeTextPlane(String(8 - i));
      rm.position.set(this.flipped ? 4.24 : -4.24, 0.045, i - 3.5);
      this.coordGroup.add(rm);
    }
  }

  createWarriorStandee(color, pieceType, isHiddenQueenBadge = false) {
    const root = new THREE.Group();
    const isWhite = color === 'white';
    const key = `${color}:${pieceType}`;
    const warriorTex = this.warriorTextures.get(key);
    const medalTex = this.medallionTextures.get(key);

    // 1. Sculpted 3D Chess Pedestal (with distinct Rook castle plinth vs officer/pawn plinth)
    const baseColor = isWhite ? 0xded8ca : 0x20242d;
    const trimColor = isWhite ? 0xd9ad3b : 0xb8292f;
    const baseMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.48, metalness: 0.28, transparent: true });
    const trimMat = new THREE.MeshStandardMaterial({
      color: trimColor,
      roughness: 0.26,
      metalness: 0.82,
      emissive: isWhite ? 0x221704 : 0x200405,
      transparent: true,
    });

    const radius = pieceType === 'king' || pieceType === 'queen' ? 0.37 : pieceType === 'pawn' ? 0.31 : 0.35;
    const plinthH = pieceType === 'king' ? 0.14 : pieceType === 'pawn' ? 0.09 : 0.12;

    const pedestal = new THREE.Group();
    if (pieceType === 'rook') {
      // Unmistakable octagonal/fortress battlement plinth for Rooks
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

    // 2. Crisp Chess Piece Medallion on front & back of pedestal (always readable at a glance!)
    const medalGeo = new THREE.CircleGeometry(0.145, 20);
    const medalMat = new THREE.MeshBasicMaterial({ map: medalTex, transparent: true });
    const medalFront = new THREE.Mesh(medalGeo, medalMat);
    medalFront.position.set(0, plinthH + 0.08, radius * 0.86);
    medalFront.rotation.x = -0.35;

    const medalBack = new THREE.Mesh(medalGeo, medalMat);
    medalBack.position.set(0, plinthH + 0.08, -radius * 0.86);
    medalBack.rotation.y = Math.PI;
    medalBack.rotation.x = -0.35;

    const billboardGroup = new THREE.Group();
    billboardGroup.add(medalFront);
    billboardGroup.add(medalBack);

    // 3. Photorealistic High-Res Warrior Miniature Card with Real Silhouette Shadows!
    const h = PIECE_HEIGHTS[pieceType] || 1.15;
    const w = h * 0.95;
    const cardGeo = new THREE.PlaneGeometry(w, h);
    const cardMat = new THREE.MeshStandardMaterial({
      map: warriorTex,
      emissiveMap: warriorTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.45,
      roughness: 0.55,
      metalness: 0.08,
      alphaTest: 0.38,
      transparent: true,
      side: THREE.DoubleSide,
    });
    const cardMesh = new THREE.Mesh(cardGeo, cardMat);
    cardMesh.position.y = plinthH + h * 0.48;
    cardMesh.castShadow = true;
    cardMesh.customDepthMaterial = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: warriorTex,
      alphaTest: 0.38,
    });
    billboardGroup.add(cardMesh);

    // 4. Floating Golden Crown Halo for own unrevealed Hidden Queen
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
      pedestal,
      hqHalo,
      color,
      pieceType,
      fadeMaterials: [baseMat, trimMat, medalMat, cardMat],
    };
    return root;
  }

  orientStandeeTowardCamera(mesh, extraYaw = 0) {
    const bb = mesh.userData.billboardGroup;
    if (!bb) return;
    const dx = this.camera.position.x - mesh.position.x;
    const dz = this.camera.position.z - mesh.position.z;
    bb.rotation.y = Math.atan2(dx, dz) + extraYaw;
  }

  setTheme(themeId) {
    if (!THEME_PALETTES[themeId]) return;
    this.themeId = themeId;
    const pal = THEME_PALETTES[themeId];
    this.scene.background = new THREE.Color(pal.bg);
    this.scene.fog.color.setHex(pal.bg);
    this.frameMesh.material.color.set(pal.frameHex);
    this.trimMesh.material.color.set(pal.trimHex);

    this.lightTileMat.map = createProceduralTileTexture(pal.lightHex, pal.grain, true);
    this.lightTileMat.roughness = pal.roughness;
    this.lightTileMat.needsUpdate = true;

    this.darkTileMat.map = createProceduralTileTexture(pal.darkHex, pal.grain, false);
    this.darkTileMat.roughness = pal.roughness;
    this.darkTileMat.needsUpdate = true;
  }

  setFlipped(flipped) {
    this.flipped = flipped;
    this.buildCoordLabels();
    this.applyCameraPreset(this.cameraPreset, true);
  }

  applyCameraPreset(preset, immediate = false) {
    this.cameraPreset = preset;
    const zSign = this.flipped ? -1 : 1;
    const targetPos =
      preset === 'top'
        ? new THREE.Vector3(0, 12.6, 1.1 * zSign)
        : new THREE.Vector3(0, 8.2, 8.6 * zSign);

    if (immediate) {
      this.camera.position.copy(targetPos);
      this.controls.update();
      return;
    }
    this.cameraTween = {
      from: this.camera.position.clone(),
      to: targetPos,
      elapsed: 0,
      duration: 0.45,
    };
  }

  sqToWorld(r, c) {
    return { x: c - 3.5, z: r - 3.5 };
  }

  handleResize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  bindPointerEvents() {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    dom.addEventListener('pointermove', (e) => {
      const sq = this.raycastSquare(e);
      if (this.callbacks.onSquareHover) this.callbacks.onSquareHover(sq);
      dom.style.cursor = sq ? 'pointer' : 'grab';
    });

    dom.addEventListener('pointerup', (e) => {
      if (!this.pointerDownPos) return;
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      this.pointerDownPos = null;
      if (dist > 8) return;
      const sq = this.raycastSquare(e);
      if (sq && this.callbacks.onSquareClick) {
        this.callbacks.onSquareClick(sq.row, sq.col);
      }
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

  syncHighlights(game, selectedSq) {
    while (this.highlightGroup.children.length > 0) {
      this.highlightGroup.remove(this.highlightGroup.children[0]);
    }
    this.hqPulseMeshes = [];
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

    if (game.state === 'SELECT_WHITE_HQ' || game.state === 'SELECT_BLACK_HQ') {
      const rank = game.state === 'SELECT_WHITE_HQ' ? 6 : 1;
      for (let c = 0; c < 8; c++) {
        addSquareOverlay(rank, c, 0xf1c40f, 0.24);
        const ring = addRing(rank, c, 0.36, 0.45, 0xffd700, 0.92);
        this.hqPulseMeshes.push(ring);
      }
      return;
    }

    if (game.last_move_squares) {
      for (const [r, c] of game.last_move_squares) {
        addSquareOverlay(r, c, 0xd6af48, 0.28);
      }
    }

    if (game.king_in_check_sq) {
      const [kr, kc] = game.king_in_check_sq;
      addSquareOverlay(kr, kc, 0xe74c3c, 0.55);
      addRing(kr, kc, 0.38, 0.47, 0xff4433, 0.95);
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
          addRing(m.to_sq[0], m.to_sq[1], 0.36, 0.45, 0xe74c3c, 0.92);
        } else if (m.reveals_hidden_queen) {
          addRing(m.to_sq[0], m.to_sq[1], 0.0, 0.22, 0xf1c40f, 0.92);
          addRing(m.to_sq[0], m.to_sq[1], 0.27, 0.34, 0xffd700, 0.68);
        } else {
          addRing(m.to_sq[0], m.to_sq[1], 0.0, 0.16, 0x2ecc71, 0.88);
        }
      }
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

  computeDuelCamera(fromW, capW) {
    const dx = capW.x - fromW.x;
    const dz = capW.z - fromW.z;
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len;
    const fz = dz / len;

    // Pick perpendicular side closest to current camera so zoom never flips 180 deg
    const toCamX = this.camera.position.x - capW.x;
    const toCamZ = this.camera.position.z - capW.z;
    const p1x = -fz;
    const p1z = fx;
    const dot1 = p1x * toCamX + p1z * toCamZ;
    const sx = dot1 >= 0 ? p1x : -p1x;
    const sz = dot1 >= 0 ? p1z : -p1z;

    const duelTarget = new THREE.Vector3(capW.x - fx * 0.22, 0.56, capW.z - fz * 0.22);
    const duelCamPos = new THREE.Vector3(
      capW.x + sx * 2.55 - fx * 0.90,
      1.92,
      capW.z + sz * 2.55 - fz * 0.90
    );
    return { fx, fz, duelTarget, duelCamPos };
  }

  startMoveAnimation(ev, gridAfter, onImpact, onComplete) {
    const hidden = new Set([`${ev.to_sq[0]},${ev.to_sq[1]}`]);
    if (ev.is_castling && ev.rook_to_sq) {
      hidden.add(`${ev.rook_to_sq[0]},${ev.rook_to_sq[1]}`);
    }
    this.syncBoardPieces(gridAfter, hidden);

    const fromW = this.sqToWorld(ev.from_sq[0], ev.from_sq[1]);
    const toW = this.sqToWorld(ev.to_sq[0], ev.to_sq[1]);
    const capW = ev.captured_sq ? this.sqToWorld(ev.captured_sq[0], ev.captured_sq[1]) : toW;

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
    let duration = 0.44;
    let duelCam = null;
    let savedCamPos = null;
    let savedTarget = null;

    if (ev.is_capture) {
      duration = isReveal ? 2.15 : 1.90;
      duelCam = this.computeDuelCamera(fromW, capW);
      savedCamPos = this.camera.position.clone();
      savedTarget = this.controls.target.clone();
      this.cameraTween = null;
      this.controls.enabled = false;
    } else if (isReveal) {
      duration = 0.78;
    } else if (isKnight) {
      duration = 0.56;
    }

    this.activeAnim = {
      ev,
      fromW,
      toW,
      capW,
      dx,
      dz,
      attackerMesh,
      defenderMesh,
      rookMesh,
      rookFromW,
      rookToW,
      isCapture: ev.is_capture,
      isReveal,
      isKnight,
      duration,
      elapsed: 0,
      dustAccum: 0,
      clash1Triggered: false,
      clash2Triggered: false,
      finisherTriggered: false,
      fallDustTriggered: false,
      morphedQueen: false,
      duelCam,
      savedCamPos,
      savedTarget,
      onImpact,
      onComplete,
    };
  }

  clearAnimations(grid = null) {
    if (this.activeAnim && this.activeAnim.savedCamPos) {
      this.camera.position.copy(this.activeAnim.savedCamPos);
      this.controls.target.copy(this.activeAnim.savedTarget);
    }
    this.controls.enabled = true;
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
    if (grid) this.syncBoardPieces(grid);
  }

  spawnDust3D(x, z, count = 2) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.065 + Math.random() * 0.05, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0xbcb19e, transparent: true, opacity: 0.52 })
      );
      m.position.set(x + (Math.random() - 0.5) * 0.25, 0.07, z + (Math.random() - 0.5) * 0.25);
      this.vfxGroup.add(m);
      this.particles.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 0.6,
        vy: 0.35 + Math.random() * 0.4,
        vz: (Math.random() - 0.5) * 0.6,
        gravity: 0.2,
        life: 0.35,
        maxLife: 0.35,
        bounce: false,
      });
    }
  }

  spawnClash3D(x, z, attackerColor, isAmbush, intensity = 'heavy') {
    const isLight = intensity === 'light';
    const sparkColors =
      attackerColor === 'black'
        ? [0xffd166, 0xff6b35, 0xff2a2a, 0xffffff]
        : [0xfff3b0, 0xffc300, 0xa8dadc, 0xffffff];

    const sparkCount = isLight ? 16 : 38;
    for (let i = 0; i < sparkCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (isLight ? 1.1 : 1.5) + Math.random() * (isLight ? 2.0 : 3.2);
      const col = sparkColors[Math.floor(Math.random() * sparkColors.length)];
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.036 + Math.random() * 0.025, 6, 6),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 1 })
      );
      m.position.set(x, 0.62, z);
      this.vfxGroup.add(m);
      this.particles.push({
        mesh: m,
        vx: Math.cos(a) * spd,
        vy: 1.5 + Math.random() * 2.4,
        vz: Math.sin(a) * spd,
        gravity: -8.8,
        life: (isLight ? 0.30 : 0.48) + Math.random() * 0.24,
        maxLife: 0.72,
        bounce: true,
      });
    }

    const slashCount = isLight ? 1 : 2;
    for (let i = 0; i < slashCount; i++) {
      const arc = new THREE.Mesh(
        new THREE.TorusGeometry(isLight ? 0.44 : 0.62, 0.034, 8, 22, Math.PI * 0.9),
        new THREE.MeshBasicMaterial({
          color: i === 0 ? (isAmbush ? 0xffd700 : 0xffffff) : 0xff7b39,
          transparent: true,
          opacity: 0.95,
          side: THREE.DoubleSide,
        })
      );
      arc.position.set(x, 0.60, z);
      arc.rotation.set(0.4 + i * 0.7, Math.random() * Math.PI, i === 0 ? 0.6 : -0.6);
      this.vfxGroup.add(arc);
      this.slashes.push({ mesh: arc, life: 0.24, maxLife: 0.24 });
    }

    const wave = new THREE.Mesh(
      new THREE.RingGeometry(0.16, 0.28, 32),
      new THREE.MeshBasicMaterial({
        color: isAmbush ? 0xffd700 : 0xffe5b4,
        transparent: true,
        opacity: isLight ? 0.65 : 0.92,
        side: THREE.DoubleSide,
      })
    );
    wave.rotation.x = -Math.PI / 2;
    wave.position.set(x, 0.05, z);
    this.vfxGroup.add(wave);
    this.shockwaves.push({ mesh: wave, life: 0.36, maxLife: 0.36, maxScale: isLight ? 2.1 : (isAmbush ? 4.4 : 3.4) });

    this.impactLight.color.setHex(isAmbush ? 0xffcf40 : 0xff9f43);
    this.impactLight.position.set(x, 1.2, z);
    this.impactLight.intensity = isLight ? 5.0 : 9.0;
    this.shakeIntensity = isLight ? 0.045 : (isAmbush ? 0.13 : 0.095);
    this.shakeTimer = isLight ? 0.14 : 0.24;

    if (!isLight) {
      const text = isAmbush ? 'AMBUSH!' : ['SLAIN!', 'STRIKE!', 'VICTORY!'][Math.floor(Math.random() * 3)];
      this.spawnCallout(x, 1.38, z, text, isAmbush ? '#ffd84d' : '#ffe8be');
    } else {
      this.spawnCallout(x, 1.26, z, 'CLANG!', '#ffffff');
    }
  }

  spawnReveal3D(x, z) {
    for (let i = 0; i < 32; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.0 + Math.random() * 2.2;
      const m = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.045, 0),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xffd700 : 0xfff3b0, transparent: true, opacity: 1 })
      );
      m.position.set(x, 0.65, z);
      this.vfxGroup.add(m);
      this.particles.push({
        mesh: m,
        vx: Math.cos(a) * spd,
        vy: 1.5 + Math.random() * 2.0,
        vz: Math.sin(a) * spd,
        gravity: -4.5,
        life: 0.55,
        maxLife: 0.55,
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
    this.shockwaves.push({ mesh: wave, life: 0.45, maxLife: 0.45, maxScale: 4.5 });

    this.impactLight.color.setHex(0xffd700);
    this.impactLight.position.set(x, 1.3, z);
    this.impactLight.intensity = 8.0;
    this.shakeIntensity = 0.09;
    this.shakeTimer = 0.22;
    this.spawnCallout(x, 1.48, z, 'HIDDEN QUEEN!', '#ffd84d');
  }

  spawnCallout(wx, wy, wz, text, color) {
    const el = document.createElement('div');
    el.className = 'callout-3d';
    el.textContent = text;
    el.style.color = color;
    this.calloutLayer.appendChild(el);
    this.callouts.push({ el, worldPos: new THREE.Vector3(wx, wy, wz), life: 0.85, maxLife: 0.85 });
  }

  updateAnimation(dt) {
    // Billboard all standing warriors cleanly toward camera + animate HQ halos
    this.pieceMeshes.forEach((mesh) => {
      this.orientStandeeTowardCamera(mesh);
      if (mesh.userData.hqHalo) {
        mesh.userData.hqHalo.rotation.y += dt * 1.8;
        mesh.userData.hqHalo.position.y = 1.30 + Math.sin(this.elapsedTotal * 3.2) * 0.04;
      }
    });

    for (const ring of this.hqPulseMeshes) {
      ring.material.opacity = 0.55 + 0.4 * Math.abs(Math.sin(this.elapsedTotal * 3.5));
    }

    if (this.cameraTween) {
      const tw = this.cameraTween;
      tw.elapsed += dt;
      const t = easeOutCubic(tw.elapsed / tw.duration);
      this.camera.position.lerpVectors(tw.from, tw.to, t);
      this.controls.update();
      if (tw.elapsed >= tw.duration) this.cameraTween = null;
    }

    if (this.activeAnim) {
      const anim = this.activeAnim;
      anim.elapsed += dt;
      const p = Math.min(1, anim.elapsed / anim.duration);
      const dirSign = anim.dx >= 0 ? 1 : -1;

      anim.dustAccum += dt;
      if (anim.dustAccum >= 0.06 && p < 0.82) {
        anim.dustAccum = 0;
        this.spawnDust3D(anim.attackerMesh.position.x, anim.attackerMesh.position.z, 1);
      }

      if (anim.isCapture) {
        const dc = anim.duelCam;
        const fx = dc.fx;
        const fz = dc.fz;

        // Cinematic Camera Zoom-In (0..0.24), Hold Duel Framing (0.24..0.82), Smooth Zoom-Out (0.82..1.0)
        if (p < 0.24) {
          const ct = easeOutCubic(p / 0.24);
          this.camera.position.lerpVectors(anim.savedCamPos, dc.duelCamPos, ct);
          this.controls.target.lerpVectors(anim.savedTarget, dc.duelTarget, ct);
        } else if (p < 0.82) {
          this.camera.position.copy(dc.duelCamPos);
          this.controls.target.copy(dc.duelTarget);
        } else {
          const ct = easeInOutQuad((p - 0.82) / 0.18);
          this.camera.position.lerpVectors(dc.duelCamPos, anim.savedCamPos, ct);
          this.controls.target.lerpVectors(dc.duelTarget, anim.savedTarget, ct);
        }

        // Compute screen-aligned lean direction (attacker always leans toward defender on screen)
        const camForward = new THREE.Vector3();
        this.camera.getWorldDirection(camForward);
        const camRightX = -camForward.z;
        const camRightZ = camForward.x;
        const screenDot = fx * camRightX + fz * camRightZ;
        const lungeSign = screenDot >= 0 ? -1 : 1;

        const guardX = anim.capW.x - fx * 0.72;
        const guardZ = anim.capW.z - fz * 0.72;
        const defStandX = anim.capW.x + fx * 0.12;
        const defStandZ = anim.capW.z + fz * 0.12;

        // Attacker Choreography across 5 combat beats
        if (p < 0.24) {
          // 1. Charge into close duel range
          const t = easeOutCubic(p / 0.24);
          anim.attackerMesh.position.x = anim.fromW.x + (guardX - anim.fromW.x) * t;
          anim.attackerMesh.position.z = anim.fromW.z + (guardZ - anim.fromW.z) * t;
          anim.attackerMesh.position.y = 0.03 + Math.abs(Math.sin(p * Math.PI * 12)) * 0.09;
          anim.attackerMesh.rotation.z = 0.14 * lungeSign * t;
        } else if (p < 0.40) {
          // 2. First Clash Strike & Recoil
          const t = (p - 0.24) / 0.16;
          const strike = Math.sin(t * Math.PI);
          anim.attackerMesh.position.x = guardX + fx * 0.44 * strike;
          anim.attackerMesh.position.z = guardZ + fz * 0.44 * strike;
          anim.attackerMesh.position.y = 0.03 + strike * 0.12;
          anim.attackerMesh.rotation.z = 0.22 * lungeSign * strike;
          if (!anim.clash1Triggered && p >= 0.30) {
            anim.clash1Triggered = true;
            this.spawnClash3D(anim.capW.x - fx * 0.24, anim.capW.z - fz * 0.24, anim.ev.attacker_color, false, 'light');
            if (anim.onImpact) anim.onImpact('clash1');
          }
        } else if (p < 0.56) {
          // 3. Defender Counter-Attack -> Attacker Blocks & Winds Up
          const t = (p - 0.40) / 0.16;
          const recoil = Math.sin(t * Math.PI);
          anim.attackerMesh.position.x = guardX - fx * 0.14 * recoil;
          anim.attackerMesh.position.z = guardZ - fz * 0.14 * recoil;
          anim.attackerMesh.position.y = 0.03 + recoil * 0.05;
          anim.attackerMesh.rotation.z = -0.14 * lungeSign * recoil;
          if (!anim.clash2Triggered && p >= 0.47) {
            anim.clash2Triggered = true;
            this.spawnClash3D(anim.capW.x - fx * 0.20, anim.capW.z - fz * 0.20, anim.ev.captured_color || anim.ev.attacker_color, false, 'light');
            if (anim.onImpact) anim.onImpact('clash2');
          }
        } else if (p < 0.69) {
          // 4. Decisive Finishing Strike!
          const t = easeOutCubic((p - 0.56) / 0.13);
          anim.attackerMesh.position.x = guardX + (anim.toW.x - guardX) * t;
          anim.attackerMesh.position.z = guardZ + (anim.toW.z - guardZ) * t;
          anim.attackerMesh.position.y = 0.03 + Math.sin(t * Math.PI) * 0.24;
          anim.attackerMesh.rotation.z = 0.28 * lungeSign * Math.sin(t * Math.PI);
          anim.attackerMesh.scale.setScalar(1 + 0.15 * Math.sin(t * Math.PI));

          if (!anim.finisherTriggered && p >= 0.63) {
            anim.finisherTriggered = true;
            this.spawnClash3D(anim.capW.x, anim.capW.z, anim.ev.attacker_color, anim.isReveal, 'heavy');
            if (anim.onImpact) anim.onImpact('finisher');
          }
        } else {
          // 5. Victorious Settle on Target Square
          const settleT = Math.min(1, (p - 0.69) / 0.12);
          anim.attackerMesh.position.set(anim.toW.x, 0.03, anim.toW.z);
          anim.attackerMesh.rotation.z = 0;
          anim.attackerMesh.scale.setScalar(1.06 - 0.06 * settleT);
        }

        // Hidden Queen Transformation during the decisive strike
        if (anim.isReveal && !anim.morphedQueen && p >= 0.60) {
          anim.morphedQueen = true;
          const curPos = anim.attackerMesh.position.clone();
          this.vfxGroup.remove(anim.attackerMesh);
          const queenMesh = this.createWarriorStandee(anim.ev.attacker_color, 'queen', false);
          queenMesh.position.copy(curPos);
          this.orientStandeeTowardCamera(queenMesh);
          this.vfxGroup.add(queenMesh);
          anim.attackerMesh = queenMesh;
        }

        // Defender Choreography: Brace -> Counter-Lunge -> Knocked Down Flat -> Fade & Disappear
        if (anim.defenderMesh) {
          this.orientStandeeTowardCamera(anim.defenderMesh);
          if (p < 0.24) {
            anim.defenderMesh.position.set(defStandX, 0.03, defStandZ);
          } else if (p < 0.40) {
            // Parry recoil
            const t = (p - 0.24) / 0.16;
            const rec = Math.sin(t * Math.PI);
            anim.defenderMesh.position.set(defStandX + fx * 0.12 * rec, 0.03, defStandZ + fz * 0.12 * rec);
            anim.defenderMesh.rotation.z = -0.14 * lungeSign * rec;
          } else if (p < 0.56) {
            // Counter-attack lunge toward attacker!
            const t = (p - 0.40) / 0.16;
            const ctr = Math.sin(t * Math.PI);
            anim.defenderMesh.position.set(defStandX - fx * 0.36 * ctr, 0.03 + ctr * 0.10, defStandZ - fz * 0.36 * ctr);
            anim.defenderMesh.rotation.z = -0.22 * lungeSign * ctr;
          } else if (p < 0.63) {
            anim.defenderMesh.position.set(defStandX, 0.03, defStandZ);
            anim.defenderMesh.rotation.z = 0;
          } else if (p < 0.76) {
            // Knocked back and FALLS FLAT onto the stone tile!
            const ft = easeOutCubic((p - 0.63) / 0.13);
            anim.defenderMesh.position.set(
              defStandX + fx * 0.34 * ft,
              0.03 + Math.sin(ft * Math.PI) * 0.12,
              defStandZ + fz * 0.34 * ft
            );
            // Fall sideways/backward down onto the board floor
            anim.defenderMesh.rotation.z = -1.48 * lungeSign * ft;
            anim.defenderMesh.userData.billboardGroup.rotation.x = -0.45 * ft;

            if (!anim.fallDustTriggered && p >= 0.73) {
              anim.fallDustTriggered = true;
              this.spawnDust3D(anim.defenderMesh.position.x, anim.defenderMesh.position.z, 5);
            }
          } else if (p < 0.88) {
            // Lies fallen for a beat, then dissolves and disappears!
            const fadeT = (p - 0.76) / 0.12;
            anim.defenderMesh.rotation.z = -1.48 * lungeSign;
            anim.defenderMesh.userData.billboardGroup.rotation.x = -0.45;
            this.setStandeeOpacity(anim.defenderMesh, 1.0 - fadeT);
            anim.defenderMesh.position.y = 0.03 - 0.06 * fadeT;
          } else {
            anim.defenderMesh.visible = false;
          }
        }
      } else {
        const t = easeInOutQuad(p);
        anim.attackerMesh.position.x = anim.fromW.x + anim.dx * t;
        anim.attackerMesh.position.z = anim.fromW.z + anim.dz * t;

        if (anim.isKnight) {
          anim.attackerMesh.position.y = 0.03 + Math.sin(t * Math.PI) * 1.35;
          anim.attackerMesh.rotation.z = -0.18 * dirSign * Math.cos(t * Math.PI);
          anim.attackerMesh.scale.setScalar(1 + 0.14 * Math.sin(t * Math.PI));
        } else {
          const steps = Math.max(2, Math.round(Math.hypot(anim.dx, anim.dz) * 2.5));
          anim.attackerMesh.position.y = 0.03 + Math.abs(Math.sin(t * Math.PI * steps)) * 0.085;
          anim.attackerMesh.rotation.z = Math.sin(t * Math.PI * steps) * 0.07;
        }
      }

      this.orientStandeeTowardCamera(anim.attackerMesh);

      if (anim.rookMesh && anim.rookFromW && anim.rookToW) {
        const rt = easeInOutQuad(p);
        anim.rookMesh.position.x = anim.rookFromW.x + (anim.rookToW.x - anim.rookFromW.x) * rt;
        anim.rookMesh.position.z = anim.rookFromW.z + (anim.rookToW.z - anim.rookFromW.z) * rt;
        anim.rookMesh.position.y = 0.03 + Math.abs(Math.sin(rt * Math.PI * 4)) * 0.06;
        this.orientStandeeTowardCamera(anim.rookMesh);
      }

      if (anim.isReveal && !anim.isCapture && !anim.morphedQueen && p >= 0.52) {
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

      if (anim.elapsed >= anim.duration) {
        if (anim.savedCamPos) {
          this.camera.position.copy(anim.savedCamPos);
          this.controls.target.copy(anim.savedTarget);
        }
        this.controls.enabled = true;
        this.vfxGroup.remove(anim.attackerMesh);
        if (anim.defenderMesh) this.vfxGroup.remove(anim.defenderMesh);
        if (anim.rookMesh) this.vfxGroup.remove(anim.rookMesh);
        const cb = anim.onComplete;
        this.activeAnim = null;
        if (cb) cb();
      }
    }

    this.particles = this.particles.filter((pt) => {
      pt.life -= dt;
      if (pt.life <= 0) {
        this.vfxGroup.remove(pt.mesh);
        return false;
      }
      pt.vy += pt.gravity * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.mesh.position.z += pt.vz * dt;
      if (pt.bounce && pt.mesh.position.y < 0.05) {
        pt.mesh.position.y = 0.05;
        pt.vy = Math.abs(pt.vy) * 0.42;
        pt.vx *= 0.72;
        pt.vz *= 0.72;
      }
      pt.mesh.material.opacity = Math.max(0, pt.life / pt.maxLife);
      return true;
    });

    this.slashes = this.slashes.filter((sl) => {
      sl.life -= dt;
      if (sl.life <= 0) {
        this.vfxGroup.remove(sl.mesh);
        return false;
      }
      sl.mesh.rotation.z += dt * 7.5;
      sl.mesh.material.opacity = sl.life / sl.maxLife;
      return true;
    });

    this.shockwaves = this.shockwaves.filter((sw) => {
      sw.life -= dt;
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

    const baseTarget =
      this.activeAnim && this.activeAnim.isCapture
        ? this.controls.target.clone()
        : new THREE.Vector3(0, 0.2, 0);

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const sx = (Math.random() - 0.5) * this.shakeIntensity;
      const sy = (Math.random() - 0.5) * this.shakeIntensity;
      this.controls.target.set(baseTarget.x + sx, baseTarget.y + sy, baseTarget.z);
    } else if (!(this.activeAnim && this.activeAnim.isCapture)) {
      this.controls.target.set(0, 0.2, 0);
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
