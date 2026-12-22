/**
 * Marble statue warriors: every chess piece comes alive as a carved, armoured marble statue with
 * real steel and gold arms. Each army keeps its stone (and the active piece theme); each piece has
 * its own kit, echoing its silhouette on the board:
 *   pawn    footman: kettle hat, spear and round shield
 *   knight  mounted knight: crested great helm on a marble war horse, lance and heater shield
 *   bishop  war priest: mitre helm, flanged mace and heater shield, cloak
 *   rook    tower guard: crenellated great helm, broad build, two-handed war hammer
 *   queen   sword maiden: crowned armet, longsword, cloak
 *   king    crowned great helm with a cross, two-handed greatsword, cloak
 *
 * Rig: the torso, head, pauldrons and cloak hang off a pelvis/chest hierarchy; arms and legs are
 * solved every frame with two-bone IK, so hands stay on the weapon grip (both hands on two-handed
 * weapons, the left behind the shield) and feet stay planted on the board. Animation is authored
 * as poses in the warrior's own space (+Z forward, -X is the sword side), see WarriorRig.apply().
 * Geometry is built once per kit and shared; materials are per warrior (themes, fades, shatter).
 */
import * as THREE from 'three';

const SEG = 16;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

/* ------------------------------------------------------------------------------------------------
 * Geometry helpers
 * --------------------------------------------------------------------------------------------- */
function lathe(points, segs = SEG, phiStart = 0, phiLength = Math.PI * 2) {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), segs, phiStart, phiLength);
}

// A limb from its joint (y = 0) down to y = -len, rounded at both ends, tapering r1 -> r2
function limb(r1, r2, len, bulge = 0, segs = 12) {
  return lathe([
    [0, -len - r2],
    [r2 * 0.72, -len - r2 * 0.72],
    [r2, -len],
    [(r1 + r2) / 2 + bulge, -len / 2],
    [r1, 0],
    [r1 * 0.72, r1 * 0.72],
    [0, r1],
  ], segs);
}

function sphere(r, sx = 1, sy = 1, sz = 1, w = 14, h = 10) {
  return new THREE.SphereGeometry(r, w, h).scale(sx, sy, sz);
}

function merge(list) {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const total = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  const position = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let off = 0;
  for (const g of parts) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    position.set(g.attributes.position.array, off * 3);
    normal.set(g.attributes.normal.array, off * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, off * 2);
    off += n;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

const cache = new Map();
function cached(key, build) {
  let g = cache.get(key);
  if (!g) {
    g = build();
    cache.set(key, g);
  }
  return g;
}

/* ------------------------------------------------------------------------------------------------
 * Armour
 * --------------------------------------------------------------------------------------------- */
const BODY = {
  torso: () => cached('torso', () => lathe([
    [0, -0.004], [0.074, 0], [0.082, 0.03], [0.097, 0.085], [0.105, 0.14], [0.101, 0.18],
    [0.085, 0.207], [0.052, 0.228], [0.034, 0.236], [0, 0.238],
  ], 20).scale(1.28, 1, 0.8)),
  // the ridge running down the breastplate catches a highlight like a real cuirass
  ridge: () => cached('ridge', () => new THREE.CylinderGeometry(0.006, 0.006, 0.17, 6).translate(0, 0.11, 0.088).rotateX(-0.08)),
  gorget: () => cached('gorget', () => lathe([[0.04, 0.2], [0.046, 0.215], [0.036, 0.255], [0.03, 0.27]], 16)),
  belt: () => cached('belt', () => new THREE.TorusGeometry(0.077, 0.009, 6, 24).rotateX(Math.PI / 2).scale(1.28, 1, 0.82)),
  skirt: () => cached('skirt', () => lathe([
    [0.108, -0.085], [0.104, -0.07], [0.09, 0.02], [0.077, 0.1], [0, 0.1],
  ], 20).scale(1.2, 1, 0.92)),
  // layered spaulder: a domed cap with two lames below, sweeping down over the upper arm
  pauldron: () => cached('pauldron', () => merge([
    new THREE.SphereGeometry(0.068, 16, 9, 0, Math.PI * 2, 0, Math.PI * 0.6).scale(1, 0.82, 1.1),
    lathe([[0.071, -0.036], [0.074, -0.026], [0.066, -0.012], [0.062, -0.006]], 16).scale(1, 1, 1.1),
    lathe([[0.066, -0.058], [0.07, -0.048], [0.062, -0.034], [0.058, -0.03]], 16).scale(1, 1, 1.1),
  ])),
  upperArm: () => cached('upperArm', () => limb(0.037, 0.032, 0.16, 0.003, 14)),
  // vambrace: swells below the elbow, narrows at the wrist, flares into the gauntlet cuff
  forearm: () => cached('forearm', () => lathe([
    [0, -0.162], [0.038, -0.156], [0.036, -0.143], [0.027, -0.128], [0.031, -0.07], [0.036, -0.02],
    [0.034, 0], [0.024, 0.024], [0, 0.034],
  ], 14)),
  couter: () => cached('couter', () => merge([
    sphere(0.04, 1, 0.95, 1.05, 12, 9),
    new THREE.ConeGeometry(0.02, 0.04, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.045),
  ])),
  gauntlet: () => cached('gauntlet', () => merge([
    sphere(0.032, 1.05, 1.1, 1.25, 12, 9),
    lathe([[0.03, -0.06], [0.04, -0.056], [0.036, -0.04], [0.03, -0.022]], 12),
  ])),
  // cuisses: full at the hip, tapering into the knee
  thigh: () => cached('thigh', () => limb(0.058, 0.044, 0.235, 0.005, 14)),
  // greaves shaped to the calf, flaring over the instep
  shin: () => cached('shin', () => lathe([
    [0, -0.245], [0.037, -0.236], [0.031, -0.215], [0.03, -0.17], [0.045, -0.085], [0.045, -0.045],
    [0.041, 0], [0.029, 0.029], [0, 0.041],
  ], 14)),
  poleyn: () => cached('poleyn', () => merge([
    sphere(0.048, 1, 1, 1.1, 12, 9),
    new THREE.ConeGeometry(0.022, 0.045, 8).rotateX(Math.PI / 2).translate(0, 0, 0.05),
  ])),
  // pointed, articulated sabatons
  sabaton: () => cached('sabaton', () => merge([
    sphere(1, 0.04, 0.03, 0.075, 14, 9).translate(0, -0.026, 0.03),
    new THREE.ConeGeometry(0.022, 0.07, 10).rotateX(Math.PI / 2).scale(1, 0.6, 1).translate(0, -0.038, 0.12),
  ])),
  face: () => cached('face', () => sphere(0.05, 0.9, 1.1, 1, 16, 12).translate(0, 0.06, 0.004)),
  cloak: () => cached('cloak', () => lathe([
    [0.18, -0.52], [0.165, -0.36], [0.135, -0.16], [0.112, -0.02], [0.1, 0.01], [0.075, 0.03],
  ], 14, Math.PI / 2, Math.PI).scale(1.15, 1, 0.8)),
};

/* Helmets: origin at the top of the neck. Each returns { stone, accent, slit } geometries. */
const HELMS = {
  pawn: () => cached('helm-pawn', () => ({
    stone: merge([
      BODY.face().clone(),
      lathe([[0.058, 0.08], [0.056, 0.1], [0.045, 0.124], [0.025, 0.137], [0, 0.14]], 16),
      new THREE.CylinderGeometry(0.094, 0.1, 0.008, 24).translate(0, 0.08, 0),
    ]),
    accent: new THREE.TorusGeometry(0.058, 0.005, 5, 20).rotateX(Math.PI / 2).translate(0, 0.088, 0),
    slit: null,
  })),
  knight: () => cached('helm-knight', () => ({
    stone: merge([
      lathe([[0, 0], [0.053, 0.002], [0.059, 0.04], [0.059, 0.095], [0.055, 0.114], [0, 0.12]], 16),
      // the crest: a carved fan running front to back
      new THREE.CylinderGeometry(0.07, 0.07, 0.012, 20, 1, false, -Math.PI / 2, Math.PI)
        .rotateZ(Math.PI / 2).translate(0, 0.12, 0).scale(1, 0.9, 1.05),
    ]),
    accent: new THREE.TorusGeometry(0.058, 0.004, 5, 20).rotateX(Math.PI / 2).translate(0, 0.05, 0),
    slit: eyeSlit(0.059),
  })),
  bishop: () => cached('helm-bishop', () => ({
    stone: merge([
      BODY.face().clone(),
      lathe([[0.052, 0.085], [0.057, 0.105], [0.053, 0.15], [0.037, 0.192], [0.014, 0.218], [0, 0.222]], 16),
    ]),
    accent: merge([
      new THREE.TorusGeometry(0.054, 0.005, 5, 20).rotateX(Math.PI / 2).translate(0, 0.09, 0),
      sphere(0.012).translate(0, 0.228, 0),
    ]),
    // the mitre's cleft, as on the board piece
    slit: new THREE.BoxGeometry(0.008, 0.07, 0.03).rotateZ(-0.5).translate(0.008, 0.165, 0.04),
  })),
  rook: () => cached('helm-rook', () => {
    const merlons = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      merlons.push(new THREE.BoxGeometry(0.026, 0.026, 0.02).rotateY(-a).translate(Math.sin(a) * 0.056, 0.13, Math.cos(a) * 0.056));
    }
    return {
      stone: merge([
        lathe([[0, 0], [0.058, 0.002], [0.064, 0.05], [0.062, 0.118], [0, 0.12]], 16),
        ...merlons,
      ]),
      accent: new THREE.TorusGeometry(0.063, 0.005, 5, 20).rotateX(Math.PI / 2).translate(0, 0.118, 0),
      slit: eyeSlit(0.064),
    };
  }),
  queen: () => cached('helm-queen', () => {
    const points = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      points.push(new THREE.CylinderGeometry(0.003, 0.005, 0.03, 5).translate(Math.sin(a) * 0.05, 0.135, Math.cos(a) * 0.05));
      points.push(sphere(0.008, 1, 1, 1, 8, 6).translate(Math.sin(a) * 0.05, 0.153, Math.cos(a) * 0.05));
    }
    return {
      stone: lathe([[0, 0], [0.05, 0.004], [0.057, 0.05], [0.055, 0.1], [0.042, 0.125], [0, 0.132]], 16),
      accent: merge([new THREE.TorusGeometry(0.052, 0.007, 6, 24).rotateX(Math.PI / 2).translate(0, 0.12, 0), ...points]),
      slit: eyeSlit(0.057),
    };
  }),
  king: () => cached('helm-king', () => {
    const points = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      points.push(new THREE.ConeGeometry(0.01, 0.03, 5).translate(Math.sin(a) * 0.058, 0.137, Math.cos(a) * 0.058));
    }
    return {
      stone: lathe([[0, 0], [0.055, 0.002], [0.061, 0.04], [0.061, 0.1], [0.056, 0.118], [0, 0.124]], 16),
      accent: merge([
        new THREE.TorusGeometry(0.06, 0.009, 6, 24).rotateX(Math.PI / 2).translate(0, 0.12, 0),
        ...points,
        new THREE.BoxGeometry(0.012, 0.06, 0.012).translate(0, 0.155, 0),
        new THREE.BoxGeometry(0.036, 0.012, 0.012).translate(0, 0.165, 0),
      ]),
      slit: eyeSlit(0.061),
    };
  }),
};

function eyeSlit(r) {
  return merge([
    new THREE.BoxGeometry(0.075, 0.008, 0.02).translate(0, 0.07, r - 0.004),
    new THREE.BoxGeometry(0.008, 0.035, 0.02).translate(0, 0.045, r - 0.002),
  ]);
}

/* ------------------------------------------------------------------------------------------------
 * Weapons (origin at the main-hand grip, the weapon runs along +Y) and shields (origin at the
 * hand, face toward +Z). `strike` is the point that lands a blow; `tip` the far end.
 * --------------------------------------------------------------------------------------------- */
function blade(len, width, guard) {
  // a diamond-section blade: a four-sided lathe, flattened
  return lathe([[width, guard], [width * 0.95, guard + 0.03], [width * 0.72, len * 0.86], [0, len]], 4, 0)
    .scale(1, 1, 0.24);
}

const WEAPONS = {
  spear: () => cached('w-spear', () => ({
    stone: new THREE.CylinderGeometry(0.0095, 0.011, 0.95, 8).translate(0, 0.14, 0),
    steel: lathe([[0.012, 0.61], [0.026, 0.65], [0.018, 0.71], [0, 0.76]], 4, 0).scale(1, 1, 0.3),
    accent: merge([
      new THREE.CylinderGeometry(0.014, 0.012, 0.03, 8).translate(0, 0.605, 0),
      new THREE.CylinderGeometry(0.013, 0.013, 0.02, 8).translate(0, -0.33, 0),
    ]),
    strike: 0.72,
    tip: 0.76,
  })),
  lance: () => cached('w-lance', () => ({
    stone: lathe([[0.016, -0.32], [0.024, -0.2], [0.03, 0.0], [0.024, 0.3], [0.011, 0.98], [0, 1.08]], 10),
    steel: null,
    accent: lathe([[0.024, 0.02], [0.07, 0.05], [0.062, 0.06], [0.028, 0.12]], 16),
    strike: 1.04,
    tip: 1.08,
  })),
  mace: () => cached('w-mace', () => {
    const flanges = [];
    for (let i = 0; i < 6; i++) {
      flanges.push(new THREE.BoxGeometry(0.006, 0.07, 0.034).translate(0, 0, 0.026).rotateY((i / 6) * Math.PI * 2).translate(0, 0.29, 0));
    }
    return {
      stone: new THREE.CylinderGeometry(0.011, 0.012, 0.36, 8).translate(0, 0.08, 0),
      steel: merge([sphere(0.03).translate(0, 0.29, 0), ...flanges, new THREE.ConeGeometry(0.012, 0.03, 6).translate(0, 0.335, 0)]),
      accent: merge([
        new THREE.CylinderGeometry(0.014, 0.014, 0.05, 8).translate(0, -0.03, 0),
        sphere(0.016).translate(0, -0.1, 0),
      ]),
      strike: 0.29,
      tip: 0.34,
    };
  }),
  hammer: () => cached('w-hammer', () => ({
    stone: new THREE.CylinderGeometry(0.012, 0.013, 0.66, 8).translate(0, 0.2, 0),
    steel: merge([
      new THREE.BoxGeometry(0.06, 0.065, 0.11).translate(0, 0.53, 0.03),
      new THREE.ConeGeometry(0.024, 0.08, 6).rotateX(-Math.PI / 2).translate(0, 0.53, -0.06),
      new THREE.ConeGeometry(0.014, 0.06, 6).translate(0, 0.59, 0),
    ]),
    accent: merge([
      new THREE.CylinderGeometry(0.015, 0.015, 0.03, 8).translate(0, -0.11, 0),
      new THREE.CylinderGeometry(0.016, 0.016, 0.02, 8).translate(0, 0.49, 0),
    ]),
    strike: 0.53,
    tip: 0.6,
    face: new THREE.Vector3(0, 0.53, 0.09),
  })),
  sword: () => cached('w-sword', () => ({
    stone: null,
    steel: blade(0.46, 0.02, 0.03),
    accent: merge([
      new THREE.BoxGeometry(0.11, 0.012, 0.018).translate(0, 0.028, 0),
      new THREE.CylinderGeometry(0.009, 0.01, 0.085, 8).translate(0, -0.02, 0),
      sphere(0.015).translate(0, -0.066, 0),
    ]),
    strike: 0.34,
    tip: 0.46,
  })),
  greatsword: () => cached('w-greatsword', () => ({
    stone: null,
    steel: blade(0.64, 0.026, 0.04),
    accent: merge([
      new THREE.BoxGeometry(0.17, 0.014, 0.02).translate(0, 0.035, 0),
      new THREE.CylinderGeometry(0.01, 0.011, 0.17, 8).translate(0, -0.05, 0),
      sphere(0.018).translate(0, -0.142, 0),
    ]),
    strike: 0.46,
    tip: 0.64,
  })),
};

const SHIELDS = {
  round: () => cached('s-round', () => {
    const cap = new THREE.SphereGeometry(0.21, 22, 6, 0, Math.PI * 2, 0, 0.58).rotateX(Math.PI / 2);
    const depth = 0.21 * (1 - Math.cos(0.58));
    const rim = 0.21 * Math.sin(0.58);
    cap.translate(0, 0, -0.21 + depth + 0.03);
    return {
      stone: merge([cap, new THREE.CircleGeometry(rim, 22).rotateY(Math.PI).translate(0, 0, 0.03)]),
      accent: merge([
        new THREE.TorusGeometry(rim, 0.007, 5, 28).translate(0, 0, 0.03),
        sphere(0.024, 1, 1, 0.7).translate(0, 0, 0.03 + depth),
      ]),
    };
  }),
  heater: () => cached('s-heater', () => {
    const s = new THREE.Shape();
    s.moveTo(-0.1, 0.11);
    s.lineTo(0.1, 0.11);
    s.lineTo(0.1, 0.0);
    s.quadraticCurveTo(0.095, -0.11, 0, -0.18);
    s.quadraticCurveTo(-0.095, -0.11, -0.1, 0.0);
    s.lineTo(-0.1, 0.11);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 10 });
    g.translate(0, 0, 0.022);
    return {
      stone: g,
      // a raised cross charge on the face
      accent: merge([
        new THREE.BoxGeometry(0.022, 0.22, 0.012).translate(0, -0.02, 0.048),
        new THREE.BoxGeometry(0.15, 0.022, 0.012).translate(0, 0.04, 0.048),
      ]),
    };
  }),
};

/* ------------------------------------------------------------------------------------------------
 * Kits and poses. A pose is authored in the warrior's own space (feet on y = 0, facing +Z, the
 * weapon arm on -X):
 *   pel   pelvis position             lean/twist/side  torso pitch (+ forward) / turn / tilt
 *   head  [pitch, yaw]                grip  main-hand position      aim  weapon direction
 *   off   shield / off-hand position  offN  shield facing           fl/fr ankle targets
 * --------------------------------------------------------------------------------------------- */
const BASE_POSE = {
  pel: [0, 0.47, 0], lean: 0.08, twist: 0, side: 0, head: [0.04, 0],
  grip: [-0.12, 0.66, 0.12], aim: [0, 1, 0.3], roll: 0,
  off: [0.13, 0.64, 0.04], offN: [0, 0, 1],
  fl: [0.075, 0.045, 0.09], fr: [-0.075, 0.045, -0.07],
};

export const KITS = {
  pawn: {
    weapon: 'spear', shield: 'round', helm: 'pawn', build: 0.98, scale: 0.9,
    guard: { grip: [-0.14, 0.64, 0.04], aim: [0.04, 0.14, 1], off: [0.1, 0.66, 0.2], offN: [0, 0, 1] },
    block: { off: [0.03, 0.7, 0.26], offN: [-0.2, 0, 1], lean: 0.02 },
    blockHigh: { off: [0.03, 0.83, 0.22], offN: [-0.1, -0.45, 1], lean: -0.02 },
  },
  knight: {
    weapon: 'lance', shield: 'heater', helm: 'knight', build: 1.0, scale: 0.84, mounted: true,
    guard: {
      pel: [0, 0.5, 0], lean: 0.1, grip: [-0.12, 0.6, 0.02], aim: [0.03, 0.05, 1],
      off: [0.13, 0.68, 0.12], offN: [0.15, 0, 1], fl: [0.15, 0.12, 0.0], fr: [-0.15, 0.12, 0.0],
    },
    block: { off: [0.05, 0.74, 0.2], offN: [-0.15, 0, 1] },
    blockHigh: { off: [0.05, 0.84, 0.18], offN: [-0.1, -0.4, 1] },
  },
  bishop: {
    weapon: 'mace', shield: 'heater', helm: 'bishop', build: 1.0, scale: 0.98, cloak: true,
    guard: { grip: [-0.15, 0.8, 0.06], aim: [0.1, 0.95, 0.25], off: [0.1, 0.66, 0.2], offN: [0, 0, 1] },
    block: { off: [0.03, 0.72, 0.26], offN: [-0.2, 0, 1] },
    blockHigh: { off: [0.03, 0.85, 0.22], offN: [-0.1, -0.45, 1] },
  },
  rook: {
    weapon: 'hammer', shield: null, twoHanded: 0.17, helm: 'rook', build: 1.16, scale: 1.0,
    guard: {
      pel: [0, 0.46, 0], lean: 0.1, grip: [-0.07, 0.6, 0.15], aim: [0.4, 0.75, 0.35],
      fl: [0.09, 0.045, 0.09], fr: [-0.09, 0.045, -0.08],
    },
    block: { grip: [-0.1, 0.78, 0.2], aim: [1, 0.35, 0.05] },
    blockHigh: { grip: [-0.1, 0.9, 0.16], aim: [1, 0.15, 0.05] },
  },
  queen: {
    weapon: 'sword', shield: null, helm: 'queen', build: 0.92, scale: 1.02, cloak: true,
    guard: {
      grip: [-0.1, 0.74, 0.2], aim: [0.15, 0.9, 0.42], off: [0.15, 0.66, -0.02],
      fl: [0.075, 0.045, -0.08], fr: [-0.07, 0.045, 0.1],
    },
    block: { grip: [-0.06, 0.82, 0.2], aim: [1, 0.3, 0.1] },
    blockHigh: { grip: [-0.08, 0.92, 0.16], aim: [1, 0.15, 0.05] },
  },
  king: {
    weapon: 'greatsword', shield: null, twoHanded: -0.1, helm: 'king', build: 1.06, scale: 1.08, cloak: true,
    guard: { grip: [-0.03, 0.7, 0.2], aim: [0.05, 0.95, 0.3] },
    block: { grip: [-0.1, 0.8, 0.2], aim: [1, 0.35, 0.05] },
    blockHigh: { grip: [-0.1, 0.92, 0.16], aim: [1, 0.15, 0.05] },
  },
};

const RECOIL = {
  lean: -0.38, twist: 0.38, pel: [0, 0.44, -0.07], head: [-0.4, 0.25],
  grip: [-0.24, 0.72, -0.04], aim: [-0.5, 0.75, -0.35], off: [0.22, 0.66, 0.0], offN: [0.7, 0.2, 0.5],
};

export function makePose(...layers) {
  const p = {};
  for (const [k, v] of Object.entries(BASE_POSE)) p[k] = Array.isArray(v) ? v.slice() : v;
  for (const layer of layers) {
    if (!layer) continue;
    for (const [k, v] of Object.entries(layer)) p[k] = Array.isArray(v) ? v.slice() : v;
  }
  return p;
}

export function kitPose(type, name) {
  const kit = KITS[type] || KITS.pawn;
  if (name === 'guard') return makePose(kit.guard);
  if (name === 'recoil') {
    const mounted = kit.mounted ? { pel: kit.guard.pel, fl: kit.guard.fl, fr: kit.guard.fr } : null;
    return makePose(kit.guard, RECOIL, mounted);
  }
  return makePose(kit.guard, kit[name]);
}

/** out = a + (b - a) * t, for every pose channel (aim re-normalised by the rig) */
export function blendPose(out, a, b, t) {
  for (const k of Object.keys(a)) {
    const va = a[k];
    const vb = b[k] ?? va;
    if (Array.isArray(va)) {
      if (!Array.isArray(out[k])) out[k] = va.slice();
      for (let i = 0; i < va.length; i++) out[k][i] = va[i] + (vb[i] - va[i]) * t;
    } else {
      out[k] = va + (vb - va) * t;
    }
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------
 * Two-bone IK. Places the upper and lower segment meshes (built hanging along -Y from their
 * joint) and returns the reached end point (the target, pulled in if out of reach).
 * --------------------------------------------------------------------------------------------- */
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _e = new THREE.Vector3();
const _seg = new THREE.Vector3();
function solveTwoBone(S, T, a, b, pole, upper, lower, elbowMesh, out) {
  _d.subVectors(T, S);
  const len = _d.length() || 1e-4;
  _d.divideScalar(len);
  const dist = Math.min(Math.max(len, Math.abs(a - b) + 1e-3), a + b - 1e-3);
  const cosA = (a * a + dist * dist - b * b) / (2 * a * dist);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_p.lengthSq() < 1e-8) _p.set(0, 0, 1);
  _p.normalize();
  _e.copy(S).addScaledVector(_d, a * cosA).addScaledVector(_p, a * sinA);
  out.copy(S).addScaledVector(_d, dist);
  upper.position.copy(S);
  upper.quaternion.setFromUnitVectors(DOWN, _seg.subVectors(_e, S).normalize());
  lower.position.copy(_e);
  lower.quaternion.setFromUnitVectors(DOWN, _seg.subVectors(out, _e).normalize());
  if (elbowMesh) elbowMesh.position.copy(_e);
  return out;
}

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
// weapon frame: +Y along the aim, its flat facing forward; roll turns the edge
function orientAlong(q, aim, roll) {
  _y.copy(aim).normalize();
  _z.set(0, 0, 1);
  if (Math.abs(_y.dot(_z)) > 0.95) _z.set(1, 0, 0);
  _x.crossVectors(_y, _z).normalize();
  _z.crossVectors(_x, _y).normalize();
  q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
  if (roll) q.multiply(_q.setFromAxisAngle(UP, roll));
  return q;
}
// shield frame: +Z along its facing, kept upright
function orientFacing(q, normal) {
  _z.copy(normal).normalize();
  _x.crossVectors(UP, _z);
  if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0);
  _x.normalize();
  _y.crossVectors(_z, _x).normalize();
  return q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

/* ------------------------------------------------------------------------------------------------
 * The warrior rig
 * --------------------------------------------------------------------------------------------- */
const LIMB = { upperArm: 0.16, forearm: 0.15 + 0.012, thigh: 0.235, shin: 0.235 };

export class WarriorRig {
  constructor(root, parts, kit) {
    this.root = root;
    Object.assign(this, parts);
    this.kit = kit;
    this.pose = kitPose(kit.type, 'guard');
    this.v = {
      S: new THREE.Vector3(), T: new THREE.Vector3(), R: new THREE.Vector3(), aim: new THREE.Vector3(),
      poleR: new THREE.Vector3(), poleL: new THREE.Vector3(), poleKnee: new THREE.Vector3(),
    };
  }

  _anchor(anchor, viaChest, out) {
    out.copy(anchor.position);
    if (viaChest) out.applyMatrix4(this.chest.matrix);
    return out.applyMatrix4(this.pelvis.matrix);
  }

  apply(P = this.pose) {
    const v = this.v;
    const kit = this.kit;
    this.pelvis.position.fromArray(P.pel);
    this.pelvis.rotation.set(0, P.twist * 0.35, 0);
    this.chest.rotation.set(P.lean, P.twist * 0.65, P.side, 'YXZ');
    // the head keeps its eyes on the opponent while the body turns and leans
    this.head.rotation.set(P.head[0] - P.lean * 0.55, P.head[1] - P.twist * 0.6, -P.side * 0.5, 'YXZ');
    this.pelvis.updateMatrix();
    this.chest.updateMatrix();

    // main arm to the grip; the weapon goes wherever the hand actually reaches
    v.aim.fromArray(P.aim).normalize();
    v.poleR.set(-0.75, -0.55, -0.35);
    this._anchor(this.shoulderR, true, v.S);
    v.T.fromArray(P.grip);
    solveTwoBone(v.S, v.T, LIMB.upperArm, LIMB.forearm, v.poleR, this.armR.upper, this.armR.lower, this.armR.elbow, v.R);
    this.weapon.position.copy(v.R);
    orientAlong(this.weapon.quaternion, v.aim, P.roll);

    // off hand: on the shaft of a two-handed weapon, behind the shield, or free
    if (kit.twoHanded) {
      v.T.copy(v.R).addScaledVector(v.aim, kit.twoHanded);
    } else if (this.shield) {
      const n = _x.fromArray(P.offN).normalize();
      this.shield.position.fromArray(P.off);
      orientFacing(this.shield.quaternion, n);
      v.T.fromArray(P.off).addScaledVector(n, -0.03);
    } else {
      v.T.fromArray(P.off);
    }
    v.poleL.set(0.75, -0.55, -0.35);
    this._anchor(this.shoulderL, true, v.S);
    solveTwoBone(v.S, v.T, LIMB.upperArm, LIMB.forearm, v.poleL, this.armL.upper, this.armL.lower, this.armL.elbow, v.R);
    if (this.offHand) {
      this.offHand.position.copy(v.R);
      this.offHand.quaternion.copy(this.armL.lower.quaternion);
    }
    if (this.shield && !kit.twoHanded) {
      // a shield is strapped to the arm: if the arm can't reach, the shield comes back with it
      this.shield.position.copy(v.R).addScaledVector(_x.fromArray(P.offN).normalize(), 0.03);
    }

    // legs: knees point forward, feet stay where the pose plants them
    for (const [leg, foot, ankle, sgn] of [[this.legL, this.footL, P.fl, 1], [this.legR, this.footR, P.fr, -1]]) {
      this._anchor(leg.hip, false, v.S);
      v.T.fromArray(ankle);
      v.poleKnee.set(sgn * 0.18, 0, 1);
      solveTwoBone(v.S, v.T, LIMB.thigh, LIMB.shin, v.poleKnee, leg.upper, leg.lower, leg.knee, v.R);
      foot.position.copy(v.R);
      foot.rotation.set(0, sgn * 0.12 + P.twist * 0.15, 0);
    }
  }
}

/* ------------------------------------------------------------------------------------------------
 * The war horse (knight). Legs are IK'd to hoof targets driven by a gallop cycle; `rear` pitches
 * the whole horse up on its hind legs.
 * --------------------------------------------------------------------------------------------- */
const HORSE = {
  barrel: () => cached('h-barrel', () => new THREE.CapsuleGeometry(0.1, 0.24, 6, 16).rotateX(Math.PI / 2).scale(0.95, 1.1, 1)),
  chest: () => cached('h-chest', () => sphere(0.114, 0.95, 1.12, 1)),
  haunch: () => cached('h-haunch', () => sphere(0.12, 1, 1.05, 1)),
  // deep from mane to throat, narrow side to side
  neck: () => cached('h-neck', () => limb(0.074, 0.05, 0.25, 0.006).scale(0.7, 1, 1.3)),
  // skull from the poll (y = 0) down the face to the muzzle; local +Z is the top of the head
  head: () => cached('h-head', () => merge([
    limb(0.046, 0.028, 0.2, 0.002).scale(0.72, 1, 1.05),
    sphere(0.052, 0.7, 1.05, 0.95).translate(0, -0.045, -0.018),
    sphere(0.034, 0.85, 1, 1).translate(0, -0.205, -0.006),
    new THREE.ConeGeometry(0.013, 0.055, 6).rotateX(Math.PI / 2).translate(0.022, 0.0, 0.045),
    new THREE.ConeGeometry(0.013, 0.055, 6).rotateX(Math.PI / 2).translate(-0.022, 0.0, 0.045),
  ])),
  mane: () => cached('h-mane', () => new THREE.BoxGeometry(0.02, 0.05, 0.25).translate(0, 0.0, 0)),
  tail: () => cached('h-tail', () => limb(0.03, 0.012, 0.24, 0.006)),
  upperLeg: () => cached('h-upper', () => limb(0.05, 0.025, 0.185, 0.006).scale(0.8, 1, 1)),
  lowerLeg: () => cached('h-lower', () => limb(0.021, 0.017, 0.185, -0.002)),
  hoof: () => cached('h-hoof', () => new THREE.CylinderGeometry(0.022, 0.028, 0.035, 10).translate(0, -0.016, 0)),
  saddle: () => cached('h-saddle', () => merge([
    sphere(0.09, 1.05, 0.3, 1.2).translate(0, 0.0, 0),
    new THREE.BoxGeometry(0.03, 0.05, 0.03).translate(0, 0.03, 0.09),
  ])),
};

const HOOVES = [
  // [x, z, gallop phase] for left fore, right fore, left hind, right hind
  { x: 0.062, z: 0.18, ph: 0.55, hind: false },
  { x: -0.062, z: 0.18, ph: 0.65, hind: false },
  { x: 0.064, z: -0.17, ph: 0.0, hind: true },
  { x: -0.064, z: -0.17, ph: 0.1, hind: true },
];

export class HorseRig {
  constructor(parts) {
    Object.assign(this, parts);
    this.gait = 0;
    this.phase = 0;
    this.rear = 0;
    this.v = { S: new THREE.Vector3(), T: new THREE.Vector3(), R: new THREE.Vector3(), pole: new THREE.Vector3() };
  }

  apply() {
    const v = this.v;
    const g = this.gait;
    const ph = this.phase * Math.PI * 2;
    // the body rocks through the gallop and rises onto the hind legs when rearing
    const pitch = -this.rear * 0.75 + Math.sin(ph) * 0.06 * g;
    this.body.rotation.x = pitch;
    this.body.position.y = 0.03 + Math.max(0, Math.sin(ph * 1)) * 0.035 * g;
    this.neck.rotation.x = 0.6 + Math.sin(ph + 1.2) * 0.12 * g - this.rear * 0.4;
    this.body.updateMatrix();
    this.legs.forEach((leg, i) => {
      const h = HOOVES[i];
      v.S.copy(leg.hip.position).applyMatrix4(this.body.matrix);
      const p = ph + h.ph * Math.PI * 2;
      if (!h.hind && this.rear > 0.05) {
        // forelegs fold and paw the air while rearing
        v.T.set(h.x, 0.16, h.z - 0.05).applyMatrix4(this.body.matrix);
        v.T.y -= 0.05 * this.rear + Math.sin(this.phase * 18 + i) * 0.03 * this.rear;
        v.T.lerp(_seg.set(h.x, 0.035, h.z), 1 - this.rear);
      } else {
        v.T.set(h.x, 0.035 + Math.max(0, Math.sin(p)) * 0.1 * g, h.z + Math.cos(p) * 0.13 * g);
      }
      v.pole.set(0, 0, h.hind ? -1 : 1);
      solveTwoBone(v.S, v.T, 0.185, 0.185 + 0.01, v.pole, leg.upper, leg.lower, null, v.R);
      leg.hoof.position.copy(v.R);
      leg.hoof.quaternion.copy(leg.lower.quaternion);
    });
  }
}

/* ------------------------------------------------------------------------------------------------
 * Building a warrior
 * --------------------------------------------------------------------------------------------- */
function makeMaterials(color, lib) {
  const isWhite = color === 'white';
  const body = (isWhite ? lib.whiteMarble : lib.blackMarble).clone();
  const gold = lib.gold.clone();
  const slit = isWhite ? lib.blackMarble.clone() : lib.gold.clone();
  const cloak = body.clone();
  cloak.side = THREE.DoubleSide;
  const steel = new THREE.MeshStandardMaterial({ color: 0xc4c8ce, metalness: 1, roughness: 0.26 });
  for (const m of [body, gold, slit, cloak, steel]) {
    m.transparent = false;
    m.opacity = 1;
    m.depthWrite = true;
  }
  body.userData.role = 'body';
  gold.userData.role = 'accent';
  slit.userData.role = 'slit';
  cloak.userData.role = 'cloak';
  steel.userData.role = 'steel';
  return { body, gold, slit, cloak, steel };
}

function mesh(geo, mat, parent, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadow;
  m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}

function buildFigure(type, kit, mats, root) {
  const build = kit.build;
  const pelvis = new THREE.Object3D();
  pelvis.matrixAutoUpdate = true;
  root.add(pelvis);
  const chest = new THREE.Object3D();
  chest.position.set(0, 0.1, 0);
  pelvis.add(chest);

  mesh(BODY.skirt(), mats.body, pelvis).scale.set(build, 1, build);
  mesh(BODY.torso(), mats.body, chest).scale.set(build, 1, build);
  mesh(BODY.ridge(), mats.body, chest).scale.set(build, 1, build);
  mesh(BODY.belt(), mats.gold, chest).scale.set(build, 1, build);
  mesh(BODY.gorget(), mats.body, chest);
  if (kit.cloak) mesh(BODY.cloak(), mats.cloak, chest).position.set(0, 0.19, -0.01);

  const head = new THREE.Object3D();
  head.position.set(0, 0.255, 0.005);
  chest.add(head);
  const helm = HELMS[kit.helm]();
  mesh(helm.stone, mats.body, head);
  if (helm.accent) mesh(helm.accent, mats.gold, head);
  if (helm.slit) mesh(helm.slit, mats.slit, head, false);

  const sx = 0.122 * build;
  const shoulderR = new THREE.Object3D();
  shoulderR.position.set(-sx, 0.186, 0);
  const shoulderL = new THREE.Object3D();
  shoulderL.position.set(sx, 0.186, 0);
  chest.add(shoulderR, shoulderL);
  for (const [anchor, sgn] of [[shoulderR, -1], [shoulderL, 1]]) {
    const p = mesh(BODY.pauldron(), mats.body, chest);
    p.position.copy(anchor.position).add(new THREE.Vector3(sgn * 0.012, 0.012, 0));
    p.rotation.z = sgn * -0.38;
    p.scale.setScalar(build);
  }

  const arm = (sideMat) => ({
    upper: mesh(BODY.upperArm(), sideMat, root),
    lower: mesh(BODY.forearm(), sideMat, root),
    elbow: mesh(BODY.couter(), sideMat, root),
  });
  const armR = arm(mats.body);
  const armL = arm(mats.body);

  const leg = (x) => {
    const hip = new THREE.Object3D();
    hip.position.set(x, -0.02, 0);
    pelvis.add(hip);
    return { hip, upper: mesh(BODY.thigh(), mats.body, root), lower: mesh(BODY.shin(), mats.body, root), knee: mesh(BODY.poleyn(), mats.body, root) };
  };
  // a rider's thighs straddle the horse's barrel
  const hipX = (kit.mounted ? 0.088 : 0.056) * build;
  const legL = leg(hipX);
  const legR = leg(-hipX);
  const footL = mesh(BODY.sabaton(), mats.body, root);
  const footR = mesh(BODY.sabaton(), mats.body, root);

  // weapon in the right hand, its gauntlet wrapped round the grip
  const w = WEAPONS[kit.weapon]();
  const weapon = new THREE.Group();
  weapon.userData = { loose: true, strike: w.strike, tip: w.tip, face: w.face || null };
  if (w.stone) mesh(w.stone, mats.body, weapon).userData.loose = true;
  if (w.steel) mesh(w.steel, mats.steel, weapon).userData.loose = true;
  if (w.accent) mesh(w.accent, mats.gold, weapon).userData.loose = true;
  mesh(BODY.gauntlet(), mats.body, weapon);
  if (kit.twoHanded) mesh(BODY.gauntlet(), mats.body, weapon).position.y = kit.twoHanded;
  root.add(weapon);

  let shield = null;
  let offHand = null;
  if (kit.shield) {
    const s = SHIELDS[kit.shield]();
    shield = new THREE.Group();
    shield.userData.loose = true;
    mesh(s.stone, mats.body, shield).userData.loose = true;
    mesh(s.accent, mats.gold, shield).userData.loose = true;
    mesh(BODY.gauntlet(), mats.body, shield).position.z = -0.01;
    root.add(shield);
  } else if (!kit.twoHanded) {
    offHand = mesh(BODY.gauntlet(), mats.body, root);
  }

  return new WarriorRig(root, {
    pelvis, chest, head, shoulderR, shoulderL, armR, armL, legL, legR, footL, footR, weapon, shield, offHand,
  }, { ...kit, type });
}

function buildHorse(mats, root) {
  const body = new THREE.Object3D();
  root.add(body);
  // the horse pivots on its hind hooves (rearing), so its parts sit relative to that point
  const pivotZ = -0.17;
  body.position.set(0, 0.03, pivotZ);
  const at = (x, y, z) => new THREE.Vector3(x, y - 0.03, z - pivotZ);
  mesh(HORSE.barrel(), mats.body, body).position.copy(at(0, 0.44, 0));
  mesh(HORSE.chest(), mats.body, body).position.copy(at(0, 0.45, 0.16));
  mesh(HORSE.haunch(), mats.body, body).position.copy(at(0, 0.465, -0.15));
  const neck = new THREE.Object3D();
  neck.position.copy(at(0, 0.5, 0.2));
  body.add(neck);
  // the neck geometry hangs along -Y; tilt it up and forward
  const neckMesh = mesh(HORSE.neck(), mats.body, neck);
  neckMesh.rotation.x = Math.PI;
  const mane = mesh(HORSE.mane(), mats.body, neck);
  mane.position.set(0, 0.13, -0.085);
  mane.rotation.x = Math.PI / 2;
  const headNode = new THREE.Object3D();
  headNode.position.set(0, 0.25, 0);
  neck.add(headNode);
  const headMesh = mesh(HORSE.head(), mats.body, headNode);
  headMesh.rotation.x = -1.2;
  const tail = mesh(HORSE.tail(), mats.body, body);
  tail.position.copy(at(0, 0.52, -0.25));
  tail.rotation.x = 0.4;
  mesh(HORSE.saddle(), mats.gold, body).position.copy(at(0, 0.545, 0.0));

  const legs = HOOVES.map((h) => {
    const hip = new THREE.Object3D();
    hip.position.copy(at(h.x, h.hind ? 0.42 : 0.4, h.z));
    body.add(hip);
    return { hip, upper: mesh(HORSE.upperLeg(), mats.body, root), lower: mesh(HORSE.lowerLeg(), mats.body, root), hoof: mesh(HORSE.hoof(), mats.gold, root) };
  });
  const rig = new HorseRig({ body, neck, legs });
  // the rider sits in the saddle and goes wherever the horse's back goes
  const seat = new THREE.Object3D();
  seat.position.copy(at(0, 0.565, 0.0));
  body.add(seat);
  return { rig, seat };
}

const gltfTemplates = new Map();
const gltfFileCache = new Map();
let gltfLoadPromise = null;
let cloneSkinnedFn = null;

/**
 * Loads optional sculpted glTF warrior models listed in /static/models/manifest.json.
 * Manifest format:
 *   { "pawn": { "file": "pawn.glb", "scale": 1.0, "yaw": 0, "keepMaterials": false, "attackClip": "..." }, ... }
 * Missing or empty manifests silently keep the built-in procedural IK statue warriors.
 */
export function loadWarriorModels() {
  if (gltfLoadPromise) return gltfLoadPromise;
  gltfLoadPromise = (async () => {
    let manifest;
    try {
      const res = await fetch('/static/models/manifest.json');
      if (!res.ok) return 0;
      manifest = await res.json();
    } catch {
      return 0;
    }
    const entries = Object.entries(manifest || {}).filter(([k, v]) => KITS[k] && v && typeof v.file === 'string');
    if (!entries.length) return 0;
    const [{ GLTFLoader }, { clone }] = await Promise.all([
      import('/static/vendor/loaders/GLTFLoader.js'),
      import('/static/vendor/utils/SkeletonUtils.js'),
    ]);
    cloneSkinnedFn = clone;
    const loader = new GLTFLoader();
    const loadFile = (file) => {
      if (!gltfFileCache.has(file)) gltfFileCache.set(file, loader.loadAsync(`/static/models/${file}`));
      return gltfFileCache.get(file);
    };
    let loaded = 0;
    await Promise.all(entries.map(async ([type, spec]) => {
      try {
        const gltf = await loadFile(spec.file);
        const root = cloneSkinnedFn ? cloneSkinnedFn(gltf.scene) : gltf.scene.clone(true);
        const hidden = new Set(Array.isArray(spec.hide) ? spec.hide : []);
        if (hidden.size) {
          root.traverse((o) => {
            if (hidden.has(o.name)) o.visible = false;
          });
        }
        root.updateMatrixWorld(true);
        const isShown = (obj) => {
          for (let cur = obj; cur; cur = cur.parent) {
            if (!cur.visible) return false;
          }
          return true;
        };
        const box = new THREE.Box3();
        root.traverse((o) => {
          if (o.isMesh && isShown(o)) box.expandByObject(o);
        });
        if (box.isEmpty()) box.setFromObject(root);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const targetH = (KITS[type].mounted ? 1.04 : 0.98 * KITS[type].scale) * (Number(spec.scale) || 1);
        const finalScale = size.y > 1e-4 ? targetH / size.y : 1;
        root.scale.setScalar(finalScale);
        root.position.set(-center.x * finalScale, -box.min.y * finalScale, -center.z * finalScale);
        if (spec.yaw) root.rotation.y = Number(spec.yaw);
        gltfTemplates.set(type, {
          scene: root,
          clips: gltf.animations || [],
          keepMaterials: Boolean(spec.keepMaterials),
          attackClip: typeof spec.attackClip === 'string' ? spec.attackClip : null,
          height: targetH,
        });
        loaded += 1;
      } catch (err) {
        console.warn(`Warrior glTF model failed for ${type}:`, spec.file, err);
      }
    }));
    return loaded;
  })();
  return gltfLoadPromise;
}

const CLIP_MATCHERS = {
  idle: /^idle$|idle|stand|guard|breathe/i,
  walk: /^walking_a$|^running_a$|walk|run|march|gallop|charge/i,
  attack: /1h_melee_attack_chop|2h_melee_attack_slice|melee_attack|attack|slash|swing|thrust|strike/i,
  block: /^block$|^blocking$|block|parry|defend/i,
  recoil: /^hit_a$|^block_hit$|recoil|hurt|damage|stagger/i,
  death: /^death_a$|death|die|collapse/i,
};

function createGltfWarrior(type, color, lib, tpl) {
  const mats = makeMaterials(color, lib);
  const group = new THREE.Group();
  group.name = `${color}-${type}-warrior-gltf`;
  const model = cloneSkinnedFn ? cloneSkinnedFn(tpl.scene) : tpl.scene.clone(true);
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    if (tpl.keepMaterials) {
      if (o.material?.clone) o.material = o.material.clone();
    } else {
      // Sculpted marble look matching each army (white/black marble + active piece theme)
      const label = `${o.name || ''} ${o.parent?.name || ''}`;
      const isSteel = /sword|knife|axe|blade/i.test(label);
      const isAccent = /crown|helm|hat|staff|shield|gold|trim/i.test(label);
      o.material = isSteel ? mats.steel : isAccent ? mats.gold : mats.body;
    }
  });
  group.add(model);

  // Optional embedded glTF animation clips (idle/walk/attack/block/recoil/death)
  let mixer = null;
  const actions = {};
  let activeAction = null;
  let activeClipKey = null;
  if (tpl.clips.length) {
    mixer = new THREE.AnimationMixer(model);
    for (const [key, rx] of Object.entries(CLIP_MATCHERS)) {
      let clip = null;
      if (key === 'attack' && tpl.attackClip) {
        clip = tpl.clips.find((c) => c.name === tpl.attackClip) || null;
      }
      if (!clip) clip = tpl.clips.find((c) => rx.test(c.name));
      if (clip) actions[key] = mixer.clipAction(clip);
    }
    if (actions.idle) {
      actions.idle.play();
      activeAction = actions.idle;
      activeClipKey = 'idle';
    }
  }

  // Minimal weapon anchor so duel contact/motion-blur helpers work uniformly with glTF models
  const weapon = new THREE.Object3D();
  weapon.position.set(-0.18, tpl.height * 0.58, 0.28);
  weapon.userData = { strike: tpl.height * 0.25, tip: tpl.height * 0.38 };
  group.add(weapon);
  const bodyPivot = new THREE.Object3D();
  const rig = {
    root: model,
    weapon,
    shield: null,
    pelvis: bodyPivot,
    mixer,
    playClip(name, { loop = true, fade = 0.14 } = {}) {
      if (!mixer || !actions[name] || activeClipKey === name) return;
      const next = actions[name];
      next.reset();
      next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
      next.clampWhenFinished = !loop;
      next.fadeIn(fade).play();
      if (activeAction) activeAction.fadeOut(fade);
      activeAction = next;
      activeClipKey = name;
    },
    updateMixer(dt) {
      if (mixer && dt > 0) mixer.update(dt);
    },
    apply(pose) {
      if (!pose || mixer) return;
      model.rotation.x = (pose.lean || 0) * 0.6;
      model.rotation.y = (pose.twist || 0) * 0.6;
      weapon.position.set(-0.18, tpl.height * 0.58 + (pose.lean || 0) * 0.08, 0.28 + Math.max(0, pose.lean || 0) * 0.16);
    },
  };
  group.userData = {
    pieceType: type,
    color,
    warrior: true,
    gltf: true,
    rig,
    horse: null,
    fadeMaterials: tpl.keepMaterials ? [] : [mats.body, mats.gold, mats.slit, mats.cloak],
    steel: mats.steel,
    height: tpl.height,
  };
  if (tpl.keepMaterials) {
    const unique = new Set();
    model.traverse((o) => {
      if (o.isMesh && o.material) unique.add(o.material);
    });
    group.userData.fadeMaterials = [...unique];
  }
  return group;
}

/**
 * Creates a marble statue warrior for a chess piece. Uses an installed glTF model from
 * /static/models/ when available, otherwise falls back to the procedural IK statue rig.
 * @returns {THREE.Group} origin on the ground, facing +Z. userData: { pieceType, color, warrior,
 *   rig (WarriorRig), horse (HorseRig|null), fadeMaterials, height }
 */
export function createWarrior(type, color, lib) {
  const tpl = gltfTemplates.get(type);
  if (tpl) return createGltfWarrior(type, color, lib, tpl);
  const kit = KITS[type] || KITS.pawn;
  const mats = makeMaterials(color, lib);
  const group = new THREE.Group();
  group.name = `${color}-${type}-warrior`;
  let rig;
  let horse = null;
  if (kit.mounted) {
    const h = buildHorse(mats, group);
    horse = h.rig;
    const rider = new THREE.Group();
    rider.scale.setScalar(kit.scale);
    // pelvis (0.5 in rider units) on the saddle
    rider.position.set(0, -0.5 * kit.scale + 0.02, 0);
    h.seat.add(rider);
    rig = buildFigure(type, kit, mats, rider);
  } else {
    const figure = new THREE.Group();
    figure.scale.setScalar(kit.scale);
    group.add(figure);
    rig = buildFigure(type, kit, mats, figure);
  }
  rig.apply();
  horse?.apply();
  group.userData = {
    pieceType: type,
    color,
    warrior: true,
    rig,
    horse,
    fadeMaterials: [mats.body, mats.gold, mats.slit, mats.cloak],
    steel: mats.steel,
    height: kit.mounted ? 1.04 : 0.98 * kit.scale,
  };
  return group;
}

/** World position of a point along the warrior's weapon (0 = grip, `strike`, `tip`) */
export function weaponPoint(warrior, along, out = new THREE.Vector3()) {
  const w = warrior.userData.rig.weapon;
  w.updateWorldMatrix(true, false);
  const face = along === 'face' && w.userData.face;
  if (face) return out.copy(face).applyMatrix4(w.matrixWorld);
  const y = typeof along === 'number' ? along : w.userData[along] ?? w.userData.strike;
  return out.set(0, y, 0).applyMatrix4(w.matrixWorld);
}
