/**
 * Sculpted Staunton chess pieces, built entirely in code.
 *
 * Bodies are lathed from carefully shaped profiles (Catmull-Rom sampled, with crisp creases where
 * mouldings step), the knight's head is an extruded, tapered horse silhouette, and gold accents are
 * kept to a few small details. Geometries are cached and shared between all pieces of a type; only
 * materials are per piece (so each piece can fade independently).
 *
 * Conventions:
 *   - Group origin is the centre of the base, y = 0 at the bottom of the felt pad.
 *   - 1 board square = 1 unit; base radius <= 0.34.
 *   - The knight's muzzle points along local +Z. Rotate the group to aim it.
 */
import * as THREE from 'three';

const RADIAL_SEGMENTS = 28;
const FELT_HEIGHT = 0.01;

/* ------------------------------ profile helpers ------------------------------ */

const S = 1; // marks a sharp corner in a profile

// Arc of control points around (0, cy) (or (cx, cy)), angles in degrees, counter-clockwise.
function arc(cy, radius, fromDeg, toDeg, steps = 10, cx = 0) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = THREE.MathUtils.degToRad(fromDeg + ((toDeg - fromDeg) * i) / steps);
    pts.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius]);
  }
  return pts;
}

// Turns control points [r, y, sharp?] into a dense, smooth profile. Smooth runs are sampled with a
// centripetal Catmull-Rom spline; sharp points end one run and start the next and are duplicated,
// which makes LatheGeometry produce a crisp crease there instead of averaging the normals.
function sampleProfile(control, density = 24, clampAxis = true) {
  const runs = [];
  let run = [];
  control.forEach((p, i) => {
    run.push(p);
    const sharp = p[2] === S || i === 0 || i === control.length - 1;
    if (sharp && run.length > 1) {
      runs.push(run);
      run = [p];
    }
  });
  const out = [];
  for (const r of runs) {
    const vecs = r.map(([x, y]) => new THREE.Vector3(x, y, 0));
    let samples;
    if (vecs.length === 2) {
      samples = [vecs[0], vecs[1]];
    } else {
      const curve = new THREE.CatmullRomCurve3(vecs, false, 'centripetal');
      const n = Math.max(vecs.length, Math.ceil(curve.getLength() * density));
      samples = curve.getSpacedPoints(n);
    }
    for (const v of samples) out.push(new THREE.Vector2(clampAxis ? Math.max(0, v.x) : v.x, v.y));
  }
  return out;
}

function lathe(control, density) {
  const pts = sampleProfile(control, density);
  return new THREE.LatheGeometry(pts, RADIAL_SEGMENTS);
}

// Radius of a sampled profile at height y (largest radius among crossings; used for the bishop slit).
function radiusAt(profile, y) {
  let best = 0;
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i];
    const b = profile[i + 1];
    if ((y - a.y) * (y - b.y) <= 0 && a.y !== b.y) {
      const t = (y - a.y) / (b.y - a.y);
      best = Math.max(best, a.x + (b.x - a.x) * t);
    }
  }
  return best;
}

// Stepped Staunton plinth shared by every piece; ends at the start of the cove into the body.
function basePlinth(R, y0 = FELT_HEIGHT * 0.6) {
  return [
    [0, y0, S],
    [R, y0, S],
    [R, y0 + 0.026],
    [R * 0.985, y0 + 0.042],
    [R * 0.94, y0 + 0.05, S],
    [R * 0.885, y0 + 0.052, S],
    [R * 0.9, y0 + 0.062],
    [R * 0.9, y0 + 0.077],
    [R * 0.855, y0 + 0.088, S],
    [R * 0.8, y0 + 0.092, S],
  ];
}

/* ------------------------------ normal smoothing ------------------------------ */

// Creased normals for non-indexed geometry (ExtrudeGeometry output is flat-shaded otherwise):
// faces sharing a vertex position are averaged when they meet at less than `creaseDeg`.
function creaseNormals(geometry, creaseDeg = 40) {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = geo.attributes.position;
  const triCount = pos.count / 3;
  const faceN = new Float32Array(triCount * 3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let t = 0; t < triCount; t++) {
    a.fromBufferAttribute(pos, t * 3);
    b.fromBufferAttribute(pos, t * 3 + 1);
    c.fromBufferAttribute(pos, t * 3 + 2);
    c.sub(b);
    a.sub(b);
    c.cross(a);
    const len = c.length();
    // area-weighted: keep un-normalised length as weight, store unit normal separately below
    faceN[t * 3] = len > 0 ? c.x / len : 0;
    faceN[t * 3 + 1] = len > 0 ? c.y / len : 0;
    faceN[t * 3 + 2] = len > 0 ? c.z / len : 0;
  }
  const key = (i) => `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  const buckets = new Map();
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    let list = buckets.get(k);
    if (!list) {
      list = [];
      buckets.set(k, list);
    }
    list.push(Math.floor(i / 3));
  }
  const cosCrease = Math.cos(THREE.MathUtils.degToRad(creaseDeg));
  const normals = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.floor(i / 3);
    const nx = faceN[t * 3];
    const ny = faceN[t * 3 + 1];
    const nz = faceN[t * 3 + 2];
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (const o of buckets.get(key(i))) {
      const ox = faceN[o * 3];
      const oy = faceN[o * 3 + 1];
      const oz = faceN[o * 3 + 2];
      if (nx * ox + ny * oy + nz * oz >= cosCrease) {
        sx += ox;
        sy += oy;
        sz += oz;
      }
    }
    const len = Math.hypot(sx, sy, sz) || 1;
    normals[i * 3] = sx / len;
    normals[i * 3 + 1] = sy / len;
    normals[i * 3 + 2] = sz / len;
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return geo;
}

// Splits every edge longer than maxLen (shared midpoints, so no T-junctions), repeatedly; only edges
// of triangles accepted by shouldRefine are considered. Used on
// the knight's extruded head before it is tapered: the extrusion caps are triangulated into long
// slivers that would otherwise fold visibly once their vertices are displaced.
function refineLongEdges(geometry, maxLen, shouldRefine = () => true, maxIter = 8) {
  const src = geometry.attributes.position;
  const verts = [];
  const index = new Map();
  const vid = (i) => {
    const x = src.getX(i);
    const y = src.getY(i);
    const z = src.getZ(i);
    const k = `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`;
    let id = index.get(k);
    if (id === undefined) {
      id = verts.length;
      verts.push([x, y, z]);
      index.set(k, id);
    }
    return id;
  };
  let tris = [];
  for (let i = 0; i < src.count; i += 3) {
    const a = vid(i);
    const b = vid(i + 1);
    const c = vid(i + 2);
    if (a !== b && b !== c && c !== a) tris.push([a, b, c]);
  }
  const ek = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  const len = (a, b) => Math.hypot(verts[a][0] - verts[b][0], verts[a][1] - verts[b][1], verts[a][2] - verts[b][2]);
  for (let iter = 0; iter < maxIter; iter++) {
    const mids = new Map();
    for (const t of tris) {
      if (!shouldRefine(t.map((v) => verts[v]))) continue;
      const [a, b, c] = t;
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        const k = ek(p, q);
        if (!mids.has(k) && len(p, q) > maxLen) {
          mids.set(k, verts.length);
          verts.push([0, 1, 2].map((d) => (verts[p][d] + verts[q][d]) / 2));
        }
      }
    }
    if (mids.size === 0) break;
    const next = [];
    for (const t of tris) {
      const m = [mids.get(ek(t[0], t[1])), mids.get(ek(t[1], t[2])), mids.get(ek(t[2], t[0]))];
      const count = m.filter((v) => v !== undefined).length;
      if (count === 0) {
        next.push(t);
      } else if (count === 3) {
        const [a, b, c] = t;
        const [ab, bc, ca] = m;
        next.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
      } else {
        // rotate (keeping winding) so that the split edges come first: edge 0 (and edge 1 if two)
        let r = 0;
        if (count === 1) {
          r = m.findIndex((v) => v !== undefined);
        } else {
          r = m[0] !== undefined && m[1] !== undefined ? 0 : m[1] !== undefined && m[2] !== undefined ? 1 : 2;
        }
        const a = t[r];
        const b = t[(r + 1) % 3];
        const c = t[(r + 2) % 3];
        const mab = m[r];
        if (count === 1) {
          next.push([a, mab, c], [mab, b, c]);
        } else {
          const mbc = m[(r + 1) % 3];
          next.push([mab, b, mbc], [a, mab, mbc], [a, mbc, c]);
        }
      }
    }
    tris = next;
  }
  const position = new Float32Array(tris.length * 9);
  let o = 0;
  for (const t of tris) {
    for (const v of t) {
      position[o++] = verts[v][0];
      position[o++] = verts[v][1];
      position[o++] = verts[v][2];
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.dispose();
  return out;
}

// Concatenates geometries (converted to non-indexed) that share position/normal/uv attributes.
function mergeGeometries(list) {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const total = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  const position = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let off = 0;
  for (const g of parts) {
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
  list.forEach((g) => g.dispose());
  parts.forEach((g) => g.dispose());
  return merged;
}

function torus(radius, tube, y, radialSeg = 6, tubularSeg = RADIAL_SEGMENTS) {
  const g = new THREE.TorusGeometry(radius, tube, radialSeg, tubularSeg);
  g.rotateX(Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

/* --------------------------------- pieces --------------------------------- */
// Each builder returns { body, gold, slit?, height, baseRadius }; geometries are cached.

function buildPawn() {
  const R = 0.27;
  const head = { cy: 0.522, r: 0.096 };
  const control = [
    ...basePlinth(R),
    [R * 0.74, 0.106],
    [R * 0.62, 0.128],
    [0.15, 0.158],
    [0.122, 0.205],
    [0.1, 0.26],
    [0.087, 0.32],
    [0.086, 0.35, S],
    [0.15, 0.362],
    [0.162, 0.374],
    [0.158, 0.388],
    [0.128, 0.398, S],
    [0.086, 0.404, S],
    [0.07, 0.425],
    ...arc(head.cy, head.r, -48, 90, 16),
  ];
  control[control.length - 1] = [0, head.cy + head.r, S];
  return {
    body: lathe(control),
    gold: torus(R * 0.885, 0.0065, FELT_HEIGHT * 0.6 + 0.054),
    height: head.cy + head.r,
    baseRadius: R,
    collarY: 0.376,
    collarR: 0.16,
  };
}

function buildRook() {
  const R = 0.3;
  const top = 0.64;
  const outer = 0.2;
  const inner = 0.142;
  const control = [
    ...basePlinth(R),
    [R * 0.76, 0.104],
    [R * 0.66, 0.124],
    [0.18, 0.16],
    [0.163, 0.24],
    [0.152, 0.34],
    [0.15, 0.42],
    [0.156, 0.47, S],
    [0.18, 0.478],
    [0.19, 0.49],
    [0.178, 0.5, S],
    [0.172, 0.506, S],
    [0.185, 0.53],
    [outer, 0.56],
    [outer + 0.006, 0.575],
    [outer, 0.59, S],
    [outer, top - 0.008],
    [outer - 0.006, top, S],
    [inner, top, S],
    [inner, top - 0.05, S],
    [0, top - 0.05, S],
  ];
  const body = lathe(control);

  // Six merlons on the rim, extruded annular sectors with a small bevel
  const merlonH = 0.08;
  const merlons = [];
  const count = 6;
  const span = ((Math.PI * 2) / count) * 0.6;
  for (let i = 0; i < count; i++) {
    const c = (i / count) * Math.PI * 2;
    const shape = new THREE.Shape();
    const a0 = c - span / 2;
    const a1 = c + span / 2;
    const ro = outer - 0.006;
    const ri = inner + 0.006;
    shape.moveTo(Math.cos(a0) * ri, Math.sin(a0) * ri);
    shape.lineTo(Math.cos(a0) * ro, Math.sin(a0) * ro);
    shape.absarc(0, 0, ro, a0, a1, false);
    shape.lineTo(Math.cos(a1) * ri, Math.sin(a1) * ri);
    shape.absarc(0, 0, ri, a1, a0, true);
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: merlonH - 0.012,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.006,
      bevelSegments: 1,
      curveSegments: 4,
    });
    g.rotateX(-Math.PI / 2);
    g.translate(0, top - 0.004 + 0.006, 0);
    merlons.push(creaseNormals(g, 50));
  }
  const merged = mergeGeometries([body.toNonIndexed(), ...merlons]);
  body.dispose();
  return {
    body: merged,
    gold: torus(R * 0.885, 0.0065, FELT_HEIGHT * 0.6 + 0.054),
    height: top - 0.004 + merlonH + 0.006,
    baseRadius: R,
  };
}

function buildBishop() {
  const R = 0.29;
  const control = [
    ...basePlinth(R),
    [R * 0.75, 0.105],
    [R * 0.63, 0.126],
    [0.158, 0.16],
    [0.128, 0.22],
    [0.104, 0.3],
    [0.088, 0.4],
    [0.082, 0.47],
    [0.083, 0.505, S],
    [0.142, 0.514],
    [0.155, 0.526],
    [0.148, 0.54, S],
    [0.108, 0.546, S],
    [0.118, 0.556],
    [0.115, 0.568, S],
    [0.08, 0.574, S],
    [0.07, 0.59],
    [0.086, 0.61],
    [0.11, 0.645],
    [0.122, 0.69],
    [0.115, 0.735],
    [0.09, 0.78],
    [0.055, 0.818],
    [0.026, 0.838, S],
    [0.024, 0.848],
    [0, 0.85, S],
  ];
  const profile = sampleProfile(control);
  const body = new THREE.LatheGeometry(profile, RADIAL_SEGMENTS);

  // Diagonal mitre slit: a thin slab whose front edge follows the mitre surface just proud of it,
  // so it reads as a narrow inlaid cut on the front of the mitre.
  const tilt = THREE.MathUtils.degToRad(50);
  const ax = new THREE.Vector3(Math.cos(tilt), Math.sin(tilt), 0);
  const centre = new THREE.Vector3(0, 0.712, 0);
  const tBack = 0.0;
  const front = [];
  for (let i = 0; i <= 48; i++) {
    const s = -0.16 + (0.32 * i) / 48;
    const y = centre.y + s * ax.y;
    const x = s * ax.x;
    if (y < 0.62 || y > 0.8) continue;
    const r = radiusAt(profile, y);
    const zz = r * r - x * x;
    if (zz <= tBack * tBack) continue;
    front.push([s, Math.sqrt(zz) + 0.0045]);
  }
  const shape = new THREE.Shape();
  shape.moveTo(front[0][0], tBack);
  for (const [s, t] of front) shape.lineTo(s, t);
  shape.lineTo(front[front.length - 1][0], tBack);
  shape.closePath();
  const slit = new THREE.ExtrudeGeometry(shape, { depth: 0.016, bevelEnabled: false });
  slit.translate(0, 0, -0.008);
  // shape (s, t, w) -> world: s along ax, t along +Z, w along the slab normal
  const nrm = new THREE.Vector3().crossVectors(ax, new THREE.Vector3(0, 0, 1)).normalize();
  const m = new THREE.Matrix4().makeBasis(ax, new THREE.Vector3(0, 0, 1), nrm);
  m.setPosition(centre);
  slit.applyMatrix4(m);
  slit.computeVertexNormals();

  const ballR = 0.028;
  const ball = new THREE.SphereGeometry(ballR, 24, 16);
  ball.translate(0, 0.85 + ballR * 0.75, 0);
  const ring = torus(R * 0.885, 0.0065, FELT_HEIGHT * 0.6 + 0.054);
  return {
    body,
    gold: mergeGeometries([ring, ball]),
    slit,
    height: 0.85 + ballR * 1.75,
    baseRadius: R,
  };
}

function buildQueen() {
  const R = 0.32;
  const rimY = 0.86;
  const rimR = 0.152;
  const control = [
    ...basePlinth(R),
    [R * 0.76, 0.106],
    [R * 0.64, 0.128],
    [0.182, 0.164],
    [0.145, 0.24],
    [0.118, 0.33],
    [0.098, 0.44],
    [0.088, 0.54],
    [0.088, 0.58, S],
    [0.155, 0.59],
    [0.17, 0.603],
    [0.162, 0.618, S],
    [0.118, 0.624, S],
    [0.132, 0.634],
    [0.128, 0.648, S],
    [0.09, 0.654, S],
    [0.078, 0.672],
    [0.082, 0.7],
    [0.1, 0.75],
    [0.128, 0.81],
    [rimR, rimY - 0.012],
    [rimR + 0.004, rimY, S],
    [rimR - 0.018, rimY + 0.004, S],
    [rimR - 0.04, rimY - 0.006, S],
    [0.1, rimY - 0.004],
    [0.07, rimY + 0.03],
    [0.03, rimY + 0.06],
    [0, rimY + 0.066, S],
  ];
  const body = lathe(control);
  const gold = [torus(R * 0.885, 0.0065, FELT_HEIGHT * 0.6 + 0.054)];
  const tipR = 0.021;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const s = new THREE.SphereGeometry(tipR, 16, 12);
    s.translate(Math.cos(a) * (rimR - 0.004), rimY + tipR * 0.85, Math.sin(a) * (rimR - 0.004));
    gold.push(s);
  }
  const ballR = 0.036;
  const ball = new THREE.SphereGeometry(ballR, 24, 16);
  const ballY = rimY + 0.066 + ballR * 0.8;
  ball.translate(0, ballY, 0);
  gold.push(ball);
  return {
    body,
    gold: mergeGeometries(gold),
    height: ballY + ballR,
    baseRadius: R,
  };
}

function buildKing() {
  const R = 0.33;
  const rimY = 0.87;
  const rimR = 0.148;
  const domeTop = rimY + 0.07;
  const control = [
    ...basePlinth(R),
    [R * 0.76, 0.106],
    [R * 0.64, 0.128],
    [0.186, 0.166],
    [0.15, 0.25],
    [0.122, 0.35],
    [0.102, 0.46],
    [0.092, 0.57],
    [0.092, 0.61, S],
    [0.158, 0.62],
    [0.174, 0.633],
    [0.166, 0.648, S],
    [0.122, 0.654, S],
    [0.136, 0.664],
    [0.132, 0.678, S],
    [0.094, 0.684, S],
    [0.082, 0.7],
    [0.086, 0.73],
    [0.104, 0.78],
    [0.128, 0.83],
    [rimR, rimY - 0.012],
    [rimR + 0.004, rimY, S],
    [rimR - 0.012, rimY + 0.006, S],
    [rimR - 0.03, rimY + 0.004],
    [0.1, rimY + 0.03],
    [0.06, rimY + 0.058],
    [0.034, domeTop - 0.004, S],
    [0.038, domeTop, S],
    [0.042, domeTop + 0.004],
    [0.036, domeTop + 0.012, S],
    [0, domeTop + 0.012, S],
  ];
  const body = lathe(control);

  // Gold cross pattee-ish: a slightly flared Latin cross, extruded with a bevel
  const w = 0.022; // half-width of the bars
  const flare = 0.008;
  const crossH = 0.165;
  const armY = 0.105;
  const armX = 0.068;
  const sh = new THREE.Shape();
  sh.moveTo(-w, 0);
  sh.lineTo(w, 0);
  sh.lineTo(w - flare * 0.5, armY - w);
  sh.lineTo(armX, armY - w - flare);
  sh.lineTo(armX, armY + w + flare);
  sh.lineTo(w - flare * 0.5, armY + w);
  sh.lineTo(w + flare, crossH);
  sh.lineTo(-w - flare, crossH);
  sh.lineTo(-w + flare * 0.5, armY + w);
  sh.lineTo(-armX, armY + w + flare);
  sh.lineTo(-armX, armY - w - flare);
  sh.lineTo(-w + flare * 0.5, armY - w);
  sh.closePath();
  const bevel = 0.007;
  const depth = 0.024;
  const cross = new THREE.ExtrudeGeometry(sh, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 4,
  });
  cross.translate(0, 0, -depth / 2);
  const crossBase = domeTop + 0.008;
  cross.translate(0, crossBase + bevel, 0);
  const crossGeo = creaseNormals(cross, 35);
  const ring = torus(R * 0.885, 0.0065, FELT_HEIGHT * 0.6 + 0.054);
  return {
    body,
    gold: mergeGeometries([ring, crossGeo]),
    height: crossBase + crossH + bevel * 2,
    baseRadius: R,
  };
}

// Horse head silhouette in (forward, up) coordinates; muzzle toward +forward.
const KNIGHT_OUTLINE = [
  [-0.165, 0.13, S], // back of the neck foot, buried in the collar
  [0.15, 0.13, S],
  [0.168, 0.18],
  [0.172, 0.235], // chest
  [0.152, 0.295],
  [0.115, 0.35], // throat
  [0.09, 0.405],
  [0.086, 0.445],
  [0.1, 0.476], // round of the jaw
  [0.14, 0.494],
  [0.2, 0.494],
  [0.252, 0.484],
  [0.284, 0.478, S], // chin
  [0.298, 0.49],
  [0.294, 0.506, S],
  [0.274, 0.514, S], // mouth
  [0.302, 0.528],
  [0.318, 0.556],
  [0.318, 0.585], // nose
  [0.302, 0.604, S],
  [0.252, 0.638], // bridge of the nose
  [0.19, 0.684],
  [0.136, 0.728], // forehead
  [0.104, 0.75, S],
  [0.098, 0.785],
  [0.082, 0.815],
  [0.064, 0.84, S], // ear tip
  [0.05, 0.81],
  [0.036, 0.782, S],
  [0.0, 0.778], // poll
  [-0.05, 0.762],
  [-0.1, 0.725],
  [-0.14, 0.665],
  [-0.166, 0.585],
  [-0.18, 0.49],
  [-0.186, 0.39],
  [-0.182, 0.29],
  [-0.174, 0.2],
  [-0.165, 0.13, S],
];

// Back-of-neck line for the mane crest (slightly inside the outline so the ridge is half buried)
const KNIGHT_MANE = [
  [-0.01, 0.768],
  [-0.06, 0.748],
  [-0.104, 0.71],
  [-0.138, 0.652],
  [-0.158, 0.58],
  [-0.17, 0.49],
  [-0.175, 0.39],
  [-0.172, 0.29],
  [-0.166, 0.21],
];

function knightOutlinePoints() {
  const pts = sampleProfile(KNIGHT_OUTLINE, 45, false);
  // drop consecutive duplicates (crease markers); the extrusion's normals are rebuilt afterwards
  const out = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || last.distanceTo(p) > 1e-5) out.push(p);
  }
  if (out[0].distanceTo(out[out.length - 1]) < 1e-5) out.pop();
  return out;
}

const smoothstep = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

// Thickness multiplier across the silhouette: the muzzle and ears taper, the cheeks swell and the
// neck flares into the collar, which turns the flat extrusion into a carved-looking head.
function knightTaper(f, y) {
  const headZone = smoothstep(0.43, 0.52, y);
  let k = 1.0 - headZone * smoothstep(0.08, 0.32, f) * 0.42;
  k *= 1 - smoothstep(0.75, 0.84, y) * 0.5;
  k *= 1 - smoothstep(-0.06, -0.19, f) * 0.3 * smoothstep(0.4, 0.75, y);
  const cheek = Math.exp(-(((f - 0.075) / 0.075) ** 2) - (((y - 0.57) / 0.07) ** 2));
  k *= 1 + cheek * 0.16;
  k *= 1 - smoothstep(0.2, 0.42, y) * smoothstep(0.62, 0.42, y) * 0.12; // waisted neck
  k *= 1 + smoothstep(0.24, 0.13, y) * 0.12; // flared foot
  return k;
}

function buildKnight() {
  const R = 0.3;
  const collarTop = 0.168;
  const control = [
    ...basePlinth(R),
    [R * 0.74, 0.106],
    [R * 0.68, 0.122, S],
    [0.215, 0.128, S],
    [0.226, 0.138],
    [0.226, 0.152],
    [0.212, collarTop, S],
    [0, collarTop, S],
  ];
  const base = lathe(control);

  const shape = new THREE.Shape(knightOutlinePoints());
  const depth = 0.12;
  const bevelT = 0.05;
  const head = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: 0.03,
    bevelOffset: -0.008,
    bevelSegments: 3,
    curveSegments: 8,
  });
  head.translate(0, 0, -depth / 2);
  // only the flat caps need refining; their boundary edges are short, so the walls stay untouched
  const capZ = depth / 2 + bevelT - 1e-4;
  const refined = refineLongEdges(head, 0.08, (tri) => tri.every((v) => Math.abs(v[2]) >= capZ));
  const pos = refined.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const f = pos.getX(i);
    const y = pos.getY(i);
    pos.setZ(i, pos.getZ(i) * knightTaper(f, y));
    // side-projected UVs, with a little of the thickness mixed in so the bevel isn't streaked
    uv[i * 2] = f * 1.6 + pos.getZ(i) * 0.8;
    uv[i * 2 + 1] = y * 1.6;
  }
  refined.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // Centre the head's mass over the base
  const shiftF = -0.035;
  refined.translate(shiftF, 0, 0);
  // shape x (forward) -> world +Z, shape z (thickness) -> world X
  refined.rotateY(-Math.PI / 2);
  const headGeo = creaseNormals(refined, 60);

  // Mane crest: a rounded ridge running down the back of the neck
  const maneCurve = new THREE.CatmullRomCurve3(
    KNIGHT_MANE.map(([f, y]) => new THREE.Vector3(0, y, f + shiftF)),
    false,
    'centripetal',
  );
  const mane = new THREE.TubeGeometry(maneCurve, 20, 0.03, 6, false);
  mane.scale(0.85, 1, 1);

  // Gold eyes, set into the sides of the head below the brow
  const halfW = depth / 2 + bevelT;
  const eyeF = 0.135;
  const eyeY = 0.676;
  const eyeX = halfW * knightTaper(eyeF, eyeY) - 0.003;
  const eyes = [];
  for (const side of [-1, 1]) {
    const e = new THREE.SphereGeometry(0.018, 16, 12);
    e.scale(0.55, 0.9, 1.3);
    e.translate(side * eyeX, eyeY, eyeF + shiftF);
    eyes.push(e);
  }
  const ring = torus(R * 0.885, 0.0065, FELT_HEIGHT * 0.6 + 0.054);

  const bodyGeo = mergeGeometries([base.toNonIndexed(), headGeo, mane.toNonIndexed()]);
  base.dispose();
  mane.dispose();
  return {
    body: bodyGeo,
    gold: mergeGeometries([ring, ...eyes]),
    height: 0.84,
    baseRadius: R,
  };
}

const BUILDERS = {
  pawn: buildPawn,
  rook: buildRook,
  knight: buildKnight,
  bishop: buildBishop,
  queen: buildQueen,
  king: buildKing,
};

const geometryCache = new Map();

function geometriesFor(type) {
  let entry = geometryCache.get(type);
  if (!entry) {
    const builder = BUILDERS[type];
    if (!builder) throw new Error(`Unknown chess piece type: ${type}`);
    entry = builder();
    // true top of the sculpt (bevels and finials included)
    let top = 0;
    for (const g of [entry.body, entry.gold]) {
      g.computeBoundingBox();
      top = Math.max(top, g.boundingBox.max.y);
    }
    entry.height = top;
    entry.felt = new THREE.CylinderGeometry(entry.baseRadius * 0.97, entry.baseRadius * 0.97, FELT_HEIGHT, RADIAL_SEGMENTS);
    entry.felt.translate(0, FELT_HEIGHT / 2, 0);
    geometryCache.set(type, entry);
  }
  return entry;
}

let hqCache = null;
function hiddenQueenGeometries() {
  if (!hqCache) {
    const pawn = geometriesFor('pawn');
    hqCache = {
      band: torus(pawn.collarR - 0.004, 0.0075, pawn.collarY, 6, RADIAL_SEGMENTS),
      halo: new THREE.TorusGeometry(0.085, 0.0055, 10, 72).rotateX(Math.PI / 2),
      haloY: pawn.height + 0.075,
    };
  }
  return hqCache;
}

/* ------------------------------- public API ------------------------------- */

function prepFade(material) {
  material.transparent = true;
  material.opacity = 1;
  material.depthWrite = true;
  return material;
}

/**
 * Creates a sculpted Staunton piece.
 * @param {'pawn'|'knight'|'bishop'|'rook'|'queen'|'king'} type
 * @param {'white'|'black'} color
 * @param {object} lib material library from createMaterialLibrary()
 * @param {{ hiddenQueen?: boolean }} opts hiddenQueen only affects pawns
 * @returns {THREE.Group} origin at the base centre; knight muzzle points along local +Z.
 *   userData = { pieceType, color, fadeMaterials, hqHalo, height }
 */
export function createChessPiece(type, color, lib, opts = {}) {
  const geo = geometriesFor(type);
  const isWhite = color === 'white';
  const group = new THREE.Group();
  group.name = `${color}-${type}`;

  const body = prepFade((isWhite ? lib.whiteMarble : lib.blackMarble).clone());
  const gold = prepFade(lib.gold.clone());
  const felt = prepFade(new THREE.MeshStandardMaterial({ color: 0x0f3a24, roughness: 1, metalness: 0 }));
  // Roles let callers restain the stone or swap the accent metal without guessing
  body.userData.role = 'body';
  gold.userData.role = 'accent';
  felt.userData.role = 'felt';
  const fadeMaterials = [body, gold, felt];

  const add = (geometry, material, shadow = true) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  add(geo.felt, felt);
  add(geo.body, body);
  add(geo.gold, gold);

  if (geo.slit) {
    const slitMat = isWhite
      ? prepFade(lib.blackMarble.clone())
      : prepFade(lib.gold.clone());
    slitMat.userData.role = 'slit';
    fadeMaterials.push(slitMat);
    add(geo.slit, slitMat);
  }

  let hqHalo = null;
  if (type === 'pawn' && opts.hiddenQueen) {
    const hq = hiddenQueenGeometries();
    add(hq.band, gold);
    // The halo glows on its own; it is not part of fadeMaterials (its resting opacity is 0.6) but is
    // disposed with the piece. Callers animate hqHalo (spin/bob/pulse opacity).
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffcf6a,
      transparent: true,
      opacity: 0.6,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    hqHalo = new THREE.Mesh(hq.halo, haloMat);
    hqHalo.position.y = hq.haloY;
    hqHalo.castShadow = false;
    hqHalo.receiveShadow = false;
    hqHalo.renderOrder = 2;
    hqHalo.name = 'hq-halo';
    hqHalo.userData.baseOpacity = 0.6;
    group.add(hqHalo);
  }

  group.userData = {
    pieceType: type,
    color,
    fadeMaterials,
    hqHalo,
    height: geo.height,
  };
  return group;
}

/** Disposes the per-piece cloned materials. Shared geometries and the library's textures are kept. */
export function disposeChessPiece(group) {
  if (!group) return;
  const seen = new Set();
  group.traverse((obj) => {
    if (!obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m && !seen.has(m)) {
        seen.add(m);
        m.dispose(); // clones share texture objects; Material.dispose() does not dispose textures
      }
    }
  });
}
