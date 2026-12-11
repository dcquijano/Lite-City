import * as THREE from 'three';

const _c = new THREE.Color();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

/**
 * Bone indices for the 14-bone humanoid rig (real-world 1.80 m scale).
 *  0 Hips       (0, 0.94, 0)
 *  1 Spine      (0, 0.16, 0) -> world 1.10
 *  2 Chest      (0, 0.24, 0) -> world 1.34
 *  3 Neck       (0, 0.20, 0) -> world 1.54
 *  4 Head       (0, 0.10, 0) -> world 1.64 (top ~1.84)
 *  5 UpperArmL  ( 0.23, 0.16, 0) -> world ( 0.23, 1.50, 0)
 *  6 ForeArmL   ( 0.02,-0.28, 0) -> world ( 0.25, 1.22, 0)
 *  7 UpperArmR  (-0.23, 0.16, 0) -> world (-0.23, 1.50, 0)
 *  8 ForeArmR   (-0.02,-0.28, 0) -> world (-0.25, 1.22, 0)
 *  9 ThighL     ( 0.105,-0.04, 0) -> world ( 0.105, 0.90, 0)
 * 10 ShinL      ( 0.0,  -0.44, 0) -> world ( 0.105, 0.46, 0)
 * 11 ThighR     (-0.105,-0.04, 0) -> world (-0.105, 0.90, 0)
 * 12 ShinR      ( 0.0,  -0.44, 0) -> world (-0.105, 0.46, 0)
 * 13 HandR      ( 0.0,  -0.27, 0) -> weapon socket at right hand
 */
export const BONES = [
  { name: 'Hips', parent: -1, pos: [0, 0.94, 0] },
  { name: 'Spine', parent: 0, pos: [0, 0.16, 0] },
  { name: 'Chest', parent: 1, pos: [0, 0.24, 0] },
  { name: 'Neck', parent: 2, pos: [0, 0.20, 0] },
  { name: 'Head', parent: 3, pos: [0, 0.09, 0] },
  { name: 'UpperArmL', parent: 2, pos: [0.225, 0.16, 0] },
  { name: 'ForeArmL', parent: 5, pos: [0.015, -0.28, 0] },
  { name: 'UpperArmR', parent: 2, pos: [-0.225, 0.16, 0] },
  { name: 'ForeArmR', parent: 7, pos: [-0.015, -0.28, 0] },
  { name: 'ThighL', parent: 0, pos: [0.105, -0.04, 0] },
  { name: 'ShinL', parent: 9, pos: [0, -0.44, 0] },
  { name: 'ThighR', parent: 0, pos: [-0.105, -0.04, 0] },
  { name: 'ShinR', parent: 11, pos: [0, -0.44, 0] },
  { name: 'HandR', parent: 8, pos: [0, -0.27, 0.02] },
];

/** Six+ distinct civilian & law-enforcement NPC archetype presets. */
export const NPC_VARIANTS = [
  { id: 'casual', style: 'tee', hairStyle: 'short', build: [1.0, 1.0], shorts: false, backpack: false },
  { id: 'business', style: 'blazer', hairStyle: 'quiff', build: [1.02, 1.03], shorts: false, backpack: false },
  { id: 'athletic', style: 'hoodie', hairStyle: 'ponytail', build: [0.96, 0.98], shorts: true, backpack: false },
  { id: 'worker', style: 'vest', hairStyle: 'short', build: [1.06, 1.02], shorts: false, backpack: false },
  { id: 'beach', style: 'tank', hairStyle: 'long', build: [0.95, 0.97], shorts: true, backpack: false },
  { id: 'street', style: 'jacket', hairStyle: 'short', build: [1.0, 1.0], shorts: false, backpack: true },
  { id: 'police', style: 'police', hairStyle: 'short', build: [1.03, 1.02], shorts: false, backpack: false },
  { id: 'swat', style: 'swat', hairStyle: 'short', build: [1.08, 1.04], shorts: false, backpack: true },
];

/** Small geometry builder that records skinIndex & skinWeight per vertex. */
class SkinnedGeoBuilder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.si = [];
    this.sw = [];
    this.idx = [];
  }

  quad(p0, p1, p2, p3, color, b0, b1 = 0, w1 = 0) {
    _c.set(color);
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const base = this.pos.length / 3;
    const w0 = 1 - w1;
    for (const p of [p0, p1, p2, p3]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(_c.r, _c.g, _c.b);
      this.si.push(b0, b1, 0, 0);
      this.sw.push(w0, w1, 0, 0);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Sculpted tapered limb / torso prism bound to bone b0 (optional top blend to b1). */
  limb(cx, y0, cz, rx0, rz0, rx1, rz1, h, segs, color, b0, b1 = b0, wTop = 0, zOffTop = 0, capBot = true, capTop = true) {
    const y1 = y0 + h;
    const ring = (y, rx, rz, zOff) => {
      const pts = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2 + Math.PI / segs;
        pts.push([cx + Math.cos(a) * rx, y, cz + zOff + Math.sin(a) * rz]);
      }
      return pts;
    };
    const bot = ring(y0, rx0, rz0, 0);
    const top = ring(y1, rx1, rz1, zOffTop);
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      this.quad(bot[j], bot[i], top[i], top[j], color, b0, b1, wTop * 0.5);
    }
    if (capTop && segs >= 4) {
      for (let i = 1; i < segs - 1; i++) {
        this.tri(top[0], top[i + 1], top[i], color, b0, b1, wTop);
      }
    }
    if (capBot && segs >= 4) {
      for (let i = 1; i < segs - 1; i++) {
        this.tri(bot[0], bot[i], bot[i + 1], color, b0);
      }
    }
  }

  tri(p0, p1, p2, color, b0, b1 = 0, w1 = 0) {
    _c.set(color);
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const base = this.pos.length / 3;
    const w0 = 1 - w1;
    for (const p of [p0, p1, p2]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(_c.r, _c.g, _c.b);
      this.si.push(b0, b1, 0, 0);
      this.sw.push(w0, w1, 0, 0);
    }
    this.idx.push(base, base + 1, base + 2);
  }

  box(cx, y0, cz, w, h, d, color, b0) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + h;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, b0);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, b0);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, b0);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, b0);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color, b0);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, b0);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

function shade(hex, mul) {
  _c.set(hex).multiplyScalar(mul);
  return _c.getHex();
}

/** Build the sculpted, rigged humanoid BufferGeometry for an outfit + archetype variant. */
export function buildCharacterGeometry(outfit) {
  const b = new SkinnedGeoBuilder();
  const skin = outfit.skin ?? 0xe0ac86;
  const hair = outfit.hair ?? 0x2b1d14;
  const shirt = outfit.shirt ?? 0xf2f2f2;
  const pants = outfit.pants ?? 0x2f4d80;
  const shoes = outfit.shoes ?? 0x1c1c1c;
  const style = outfit.style || 'tee';
  const shorts = !!outfit.shorts;
  const shirtDark = shade(shirt, 0.78);
  const pantsDark = shade(pants, 0.82);

  // ---- Hips & Pelvis (bone 0) ----
  b.limb(0, 0.86, 0, 0.195, 0.125, 0.185, 0.12, 0.13, 8, pants, 0);
  // Belt + buckle
  b.limb(0, 0.965, 0, 0.19, 0.126, 0.19, 0.126, 0.045, 8, style === 'police' || style === 'swat' ? 0x181a1f : 0x2a2420, 0);
  b.box(0, 0.968, 0.124, 0.055, 0.04, 0.02, 0xb8a468, 0);

  // ---- Lower Torso / Waist (bone 1: Spine) ----
  const innerShirt = style === 'blazer' ? 0xf2f4f8 : style === 'jacket' ? 0xdcded8 : shirt;
  b.limb(0, 0.99, 0, 0.185, 0.12, 0.21, 0.135, 0.23, 8, style === 'vest' ? 0xd8a820 : shirt, 1, 2, 0.35);

  // ---- Upper Chest & Shoulders (bone 2: Chest) ----
  b.limb(0, 1.21, 0, 0.21, 0.135, 0.235, 0.135, 0.28, 8, style === 'vest' ? 0xd8a820 : shirt, 2);
  b.limb(0, 1.48, 0, 0.23, 0.13, 0.11, 0.09, 0.06, 8, shirtDark, 2); // trapezius slope

  // Variant chest garments (lapels, ties, vests, hoodie pocket, backpack, police badge)
  if (style === 'blazer') {
    b.box(0, 1.15, 0.122, 0.09, 0.33, 0.03, innerShirt, 2); // dress shirt front
    b.box(0, 1.18, 0.138, 0.035, 0.26, 0.015, 0x8f242c, 2); // necktie
    b.box(0.08, 1.32, 0.126, 0.06, 0.18, 0.025, shirtDark, 2); // lapels
    b.box(-0.08, 1.32, 0.126, 0.06, 0.18, 0.025, shirtDark, 2);
  } else if (style === 'jacket') {
    b.box(0, 1.04, 0.122, 0.1, 0.42, 0.028, innerShirt, 2);
    b.box(0, 1.47, -0.02, 0.22, 0.08, 0.2, shirtDark, 2); // jacket collar
  } else if (style === 'hoodie') {
    b.box(0, 1.46, -0.09, 0.24, 0.1, 0.14, shirtDark, 2); // folded hood at back
    b.box(0, 1.02, 0.126, 0.22, 0.11, 0.03, shirtDark, 1); // front kangaroo pocket
  } else if (style === 'vest') {
    // High-vis reflective silver/lime bands on work vest
    b.box(0, 1.12, 0.136, 0.36, 0.04, 0.02, 0xe8edf2, 1);
    b.box(0, 1.3, 0.138, 0.38, 0.04, 0.02, 0xe8edf2, 2);
    b.box(0, 1.12, -0.136, 0.36, 0.04, 0.02, 0xe8edf2, 1);
    b.box(0, 1.3, -0.138, 0.38, 0.04, 0.02, 0xe8edf2, 2);
  } else if (style === 'police') {
    b.box(0.09, 1.36, 0.136, 0.05, 0.055, 0.015, 0xe8c448, 2); // badge
    b.box(0, 1.24, 0.136, 0.032, 0.22, 0.015, 0x10141c, 2); // tie
    b.box(0.15, 0.97, 0.08, 0.06, 0.08, 0.06, 0x16181c, 0); // duty belt pouch
    b.box(-0.15, 0.97, 0.08, 0.06, 0.08, 0.06, 0x16181c, 0);
  } else if (style === 'swat') {
    b.box(0, 1.14, 0, 0.44, 0.34, 0.31, 0x262b33, 2); // tactical plate carrier
    b.box(0, 1.22, 0.16, 0.28, 0.12, 0.04, 0x181b20, 2); // mag pouches
  }
  if (outfit.backpack) {
    b.box(0, 1.12, -0.19, 0.28, 0.34, 0.14, style === 'swat' ? 0x1c2026 : 0x3a4654, 2);
  }

  // ---- Neck (bone 3) & Sculpted Head (bone 4) ----
  b.limb(0, 1.52, 0, 0.06, 0.058, 0.055, 0.055, 0.11, 7, skin, 3);
  // Sculpted cranium + jaw (octagonal tapered silhouette, much nicer than a cube!)
  b.limb(0, 1.60, 0, 0.075, 0.085, 0.108, 0.118, 0.085, 8, skin, 4); // jaw/chin
  b.limb(0, 1.685, 0, 0.108, 0.118, 0.105, 0.115, 0.11, 8, skin, 4); // mid face
  b.limb(0, 1.795, 0, 0.105, 0.115, 0.072, 0.08, 0.048, 8, hair, 4); // crown
  // Subtle facial features (nose, brows, eyes, ears)
  b.box(0, 1.68, 0.115, 0.028, 0.045, 0.028, shade(skin, 0.92), 4); // nose
  b.box(0.042, 1.715, 0.112, 0.028, 0.02, 0.012, 0x151518, 4); // eye L
  b.box(-0.042, 1.715, 0.112, 0.028, 0.02, 0.012, 0x151518, 4); // eye R
  b.box(0.042, 1.738, 0.113, 0.036, 0.012, 0.012, hair, 4); // brow L
  b.box(-0.042, 1.738, 0.113, 0.036, 0.012, 0.012, hair, 4); // brow R
  b.box(0.108, 1.70, -0.01, 0.024, 0.05, 0.032, shade(skin, 0.93), 4); // ear L
  b.box(-0.108, 1.70, -0.01, 0.024, 0.05, 0.032, shade(skin, 0.93), 4); // ear R

  // Hair variants & hats (bone 4)
  const hairStyle = outfit.hairStyle || 'short';
  b.box(0, 1.71, -0.095, 0.21, 0.14, 0.06, hair, 4); // back hair cap
  if (hairStyle === 'quiff') {
    b.box(0, 1.825, 0.04, 0.16, 0.055, 0.16, hair, 4);
  } else if (hairStyle === 'ponytail') {
    b.limb(0, 1.62, -0.14, 0.032, 0.032, 0.048, 0.048, 0.14, 6, hair, 4);
  } else if (hairStyle === 'long') {
    b.box(0, 1.58, -0.10, 0.22, 0.24, 0.06, hair, 4);
    b.box(0.105, 1.62, -0.02, 0.035, 0.18, 0.1, hair, 4);
    b.box(-0.105, 1.62, -0.02, 0.035, 0.18, 0.1, hair, 4);
  }
  if (style === 'beach') {
    b.box(0, 1.715, 0.118, 0.14, 0.032, 0.018, 0x111418, 4); // sunglasses
  }
  if (outfit.hat === 'cap') {
    b.limb(0, 1.78, 0, 0.115, 0.125, 0.1, 0.105, 0.08, 8, outfit.hatColor, 4);
    b.box(0, 1.79, 0.14, 0.18, 0.022, 0.12, shade(outfit.hatColor, 0.85), 4);
  } else if (outfit.hat === 'beanie') {
    b.limb(0, 1.77, 0, 0.118, 0.128, 0.08, 0.085, 0.13, 8, outfit.hatColor, 4);
    b.box(0, 1.9, 0, 0.055, 0.04, 0.055, outfit.hatColor, 4);
  } else if (outfit.hat === 'helmet') {
    b.limb(0, 1.74, 0, 0.132, 0.142, 0.112, 0.12, 0.14, 8, outfit.hatColor, 4);
    if (style === 'swat') b.box(0, 1.72, 0.128, 0.17, 0.06, 0.03, 0x162230, 4); // tactical visor
  }

  // ---- Arms (UpperArmL=5, ForeArmL=6, UpperArmR=7, ForeArmR=8) ----
  const longSleeve = style === 'blazer' || style === 'jacket' || style === 'hoodie' || style === 'swat';
  const shortSleeve = style === 'tee' || style === 'police' || style === 'vest';
  const sleeveCol = style === 'vest' ? 0x3b4450 : shirt;
  for (const [side, bUp, bLo] of [[1, 5, 6], [-1, 7, 8]]) {
    const ux = side * 0.225;
    const lx = side * 0.24;
    // Shoulder cap + upper arm (y = 1.50 down to 1.22)
    b.limb(ux, 1.35, 0, 0.06, 0.06, 0.072, 0.072, 0.16, 7, style === 'tank' ? skin : sleeveCol, bUp);
    b.limb(ux, 1.21, 0, 0.054, 0.054, 0.06, 0.06, 0.15, 7, (longSleeve || shortSleeve) ? sleeveCol : skin, bUp);
    // Forearm (y = 1.22 down to 0.96) + hand
    b.limb(lx, 0.97, 0, 0.044, 0.046, 0.053, 0.053, 0.25, 7, longSleeve ? sleeveCol : skin, bLo);
    b.box(lx, 0.89, 0.01, 0.072, 0.095, 0.055, style === 'swat' ? 0x1c1e22 : skin, bLo);
  }

  // ---- Legs (ThighL=9, ShinL=10, ThighR=11, ShinR=12) ----
  for (const [side, bTh, bSh] of [[1, 9, 10], [-1, 11, 12]]) {
    const x = side * 0.105;
    // Thigh (y = 0.90 down to 0.46)
    b.limb(x, 0.46, 0, 0.074, 0.078, 0.096, 0.098, 0.44, 7, pants, bTh);
    // Shin / calf (y = 0.46 down to 0.10)
    b.limb(x, 0.10, 0, 0.056, 0.06, 0.072, 0.076, 0.36, 7, shorts ? skin : pantsDark, bSh);
    // Sculpted sneaker / boot (y = 0.00 to 0.11)
    b.box(x, 0.0, 0.032, 0.115, 0.095, 0.24, shoes, bSh);
    b.box(x, 0.0, 0.035, 0.122, 0.03, 0.25, shade(shoes, 1.35), bSh); // sole trim
  }

  return b.build();
}

/** Create a fresh Bone array + THREE.Skeleton matching BONES. */
export function createRigSkeleton() {
  const bones = BONES.map((def) => {
    const bone = new THREE.Bone();
    bone.name = def.name;
    bone.position.set(def.pos[0], def.pos[1], def.pos[2]);
    return bone;
  });
  for (let i = 0; i < BONES.length; i++) {
    const p = BONES[i].parent;
    if (p >= 0) bones[p].add(bones[i]);
  }
  const skeleton = new THREE.Skeleton(bones);
  return { bones, skeleton, rootBone: bones[0] };
}

// ============================================================================
// Shared AnimationClip Library (driven by THREE.AnimationMixer with crossfades)
// ============================================================================
let _clips = null;

function qTrack(bone, times, eulers) {
  const vals = [];
  for (const [rx, ry, rz] of eulers) {
    _q.setFromEuler(_e.set(rx, ry, rz, 'XYZ'));
    vals.push(_q.x, _q.y, _q.z, _q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, vals);
}

function pTrack(bone, times, positions) {
  const vals = [];
  for (const [x, y, z] of positions) vals.push(x, y, z);
  return new THREE.VectorKeyframeTrack(`${bone}.position`, times, vals);
}

function buildWalkCycle(name, dur, stride, knee, armSwing, lean, bounce, hipY = 0.94) {
  const t = [0, dur * 0.25, dur * 0.5, dur * 0.75, dur];
  const s = stride, a = armSwing;
  return new THREE.AnimationClip(name, dur, [
    pTrack('Hips', t, [
      [0, hipY, 0], [0, hipY + bounce, 0], [0, hipY, 0], [0, hipY + bounce, 0], [0, hipY, 0],
    ]),
    qTrack('Hips', t, [
      [lean * 0.3, 0.08, 0.02], [lean * 0.3, 0, -0.02], [lean * 0.3, -0.08, -0.02], [lean * 0.3, 0, 0.02], [lean * 0.3, 0.08, 0.02],
    ]),
    qTrack('Spine', t, [
      [lean * 0.7, -0.06, 0], [lean * 0.7, 0, 0], [lean * 0.7, 0.06, 0], [lean * 0.7, 0, 0], [lean * 0.7, -0.06, 0],
    ]),
    qTrack('Chest', t, [
      [0, -0.06, 0], [0, 0, 0], [0, 0.06, 0], [0, 0, 0], [0, -0.06, 0],
    ]),
    qTrack('ThighL', t, [[-s, 0, 0], [0, 0, 0], [s * 0.85, 0, 0], [-s * 0.2, 0, 0], [-s, 0, 0]]),
    qTrack('ShinL', t, [[knee * 0.25, 0, 0], [knee * 0.12, 0, 0], [knee * 0.55, 0, 0], [knee, 0, 0], [knee * 0.25, 0, 0]]),
    qTrack('ThighR', t, [[s * 0.85, 0, 0], [-s * 0.2, 0, 0], [-s, 0, 0], [0, 0, 0], [s * 0.85, 0, 0]]),
    qTrack('ShinR', t, [[knee * 0.55, 0, 0], [knee, 0, 0], [knee * 0.25, 0, 0], [knee * 0.12, 0, 0], [knee * 0.55, 0, 0]]),
    qTrack('UpperArmL', t, [[a, 0, 0.07], [0, 0, 0.07], [-a, 0, 0.07], [0, 0, 0.07], [a, 0, 0.07]]),
    qTrack('ForeArmL', t, [[-Math.abs(a) * 0.7 - 0.15, 0, 0], [-0.25, 0, 0], [-Math.abs(a) * 1.05 - 0.2, 0, 0], [-0.25, 0, 0], [-Math.abs(a) * 0.7 - 0.15, 0, 0]]),
    qTrack('UpperArmR', t, [[-a, 0, -0.07], [0, 0, -0.07], [a, 0, -0.07], [0, 0, -0.07], [-a, 0, -0.07]]),
    qTrack('ForeArmR', t, [[-Math.abs(a) * 1.05 - 0.2, 0, 0], [-0.25, 0, 0], [-Math.abs(a) * 0.7 - 0.15, 0, 0], [-0.25, 0, 0], [-Math.abs(a) * 1.05 - 0.2, 0, 0]]),
  ]);
}

export function getCharacterClips() {
  if (_clips) return _clips;

  const idle = new THREE.AnimationClip('idle', 2.4, [
    pTrack('Hips', [0, 1.2, 2.4], [[0, 0.94, 0], [0, 0.955, 0], [0, 0.94, 0]]),
    qTrack('Hips', [0, 1.2, 2.4], [[0, 0.02, 0], [0, -0.02, 0], [0, 0.02, 0]]),
    qTrack('Spine', [0, 1.2, 2.4], [[0.01, 0, 0], [-0.015, 0, 0], [0.01, 0, 0]]),
    qTrack('Chest', [0, 1.2, 2.4], [[0.01, 0, 0], [-0.02, 0, 0], [0.01, 0, 0]]),
    qTrack('UpperArmL', [0, 1.2, 2.4], [[0.03, 0, 0.08], [-0.02, 0, 0.1], [0.03, 0, 0.08]]),
    qTrack('ForeArmL', [0, 1.2, 2.4], [[-0.14, 0, 0], [-0.18, 0, 0], [-0.14, 0, 0]]),
    qTrack('UpperArmR', [0, 1.2, 2.4], [[-0.02, 0, -0.08], [0.03, 0, -0.1], [-0.02, 0, -0.08]]),
    qTrack('ForeArmR', [0, 1.2, 2.4], [[-0.14, 0, 0], [-0.18, 0, 0], [-0.14, 0, 0]]),
    qTrack('ThighL', [0, 2.4], [[0, 0, 0.02], [0, 0, 0.02]]),
    qTrack('ShinL', [0, 2.4], [[0.04, 0, 0], [0.04, 0, 0]]),
    qTrack('ThighR', [0, 2.4], [[0, 0, -0.02], [0, 0, -0.02]]),
    qTrack('ShinR', [0, 2.4], [[0.04, 0, 0], [0.04, 0, 0]]),
  ]);

  const walk = buildWalkCycle('walk', 0.92, 0.44, 0.55, 0.38, 0.04, 0.022, 0.94);
  const run = buildWalkCycle('run', 0.62, 0.72, 1.0, 0.68, 0.14, 0.045, 0.92);
  const sprint = buildWalkCycle('sprint', 0.48, 0.96, 1.32, 0.95, 0.28, 0.062, 0.89);

  const crouchIdle = new THREE.AnimationClip('crouchIdle', 1.8, [
    pTrack('Hips', [0, 0.9, 1.8], [[0, 0.64, -0.04], [0, 0.655, -0.04], [0, 0.64, -0.04]]),
    qTrack('Spine', [0, 1.8], [[0.28, 0, 0], [0.28, 0, 0]]),
    qTrack('Chest', [0, 1.8], [[0.14, 0, 0], [0.14, 0, 0]]),
    qTrack('ThighL', [0, 1.8], [[-1.08, 0, 0.08], [-1.08, 0, 0.08]]),
    qTrack('ShinL', [0, 1.8], [[1.42, 0, 0], [1.42, 0, 0]]),
    qTrack('ThighR', [0, 1.8], [[-0.95, 0, -0.08], [-0.95, 0, -0.08]]),
    qTrack('ShinR', [0, 1.8], [[1.32, 0, 0], [1.32, 0, 0]]),
    qTrack('UpperArmL', [0, 1.8], [[-0.35, 0, 0.12], [-0.35, 0, 0.12]]),
    qTrack('ForeArmL', [0, 1.8], [[-0.65, 0, 0], [-0.65, 0, 0]]),
    qTrack('UpperArmR', [0, 1.8], [[-0.35, 0, -0.12], [-0.35, 0, -0.12]]),
    qTrack('ForeArmR', [0, 1.8], [[-0.65, 0, 0], [-0.65, 0, 0]]),
  ]);

  const crouchWalk = buildWalkCycle('crouchWalk', 0.85, 0.42, 1.25, 0.26, 0.34, 0.025, 0.66);

  const jumpStart = new THREE.AnimationClip('jumpStart', 0.25, [
    pTrack('Hips', [0, 0.08, 0.25], [[0, 0.86, 0], [0, 0.74, 0], [0, 0.98, 0]]),
    qTrack('Spine', [0, 0.08, 0.25], [[0.18, 0, 0], [0.28, 0, 0], [-0.06, 0, 0]]),
    qTrack('ThighL', [0, 0.08, 0.25], [[-0.5, 0, 0], [-0.95, 0, 0], [-0.45, 0, 0]]),
    qTrack('ShinL', [0, 0.08, 0.25], [[0.7, 0, 0], [1.2, 0, 0], [0.55, 0, 0]]),
    qTrack('ThighR', [0, 0.08, 0.25], [[-0.5, 0, 0], [-0.95, 0, 0], [0.25, 0, 0]]),
    qTrack('ShinR', [0, 0.08, 0.25], [[0.7, 0, 0], [1.2, 0, 0], [0.35, 0, 0]]),
    qTrack('UpperArmL', [0, 0.25], [[0.3, 0, 0.15], [-1.35, 0, 0.25]]),
    qTrack('UpperArmR', [0, 0.25], [[0.3, 0, -0.15], [-1.35, 0, -0.25]]),
  ]);

  const jumpAir = new THREE.AnimationClip('jumpAir', 0.6, [
    pTrack('Hips', [0, 0.6], [[0, 0.96, 0], [0, 0.96, 0]]),
    qTrack('Spine', [0, 0.6], [[0.08, 0, 0], [0.12, 0, 0]]),
    qTrack('ThighL', [0, 0.6], [[-0.65, 0, 0.06], [-0.55, 0, 0.06]]),
    qTrack('ShinL', [0, 0.6], [[0.92, 0, 0], [0.78, 0, 0]]),
    qTrack('ThighR', [0, 0.6], [[0.22, 0, -0.06], [0.15, 0, -0.06]]),
    qTrack('ShinR', [0, 0.6], [[0.45, 0, 0], [0.55, 0, 0]]),
    qTrack('UpperArmL', [0, 0.6], [[-1.55, 0, 0.35], [-1.4, 0, 0.32]]),
    qTrack('ForeArmL', [0, 0.6], [[-0.5, 0, 0], [-0.4, 0, 0]]),
    qTrack('UpperArmR', [0, 0.6], [[-1.55, 0, -0.35], [-1.4, 0, -0.32]]),
    qTrack('ForeArmR', [0, 0.6], [[-0.5, 0, 0], [-0.4, 0, 0]]),
  ]);

  const jumpLand = new THREE.AnimationClip('jumpLand', 0.26, [
    pTrack('Hips', [0, 0.1, 0.26], [[0, 0.9, 0], [0, 0.72, 0], [0, 0.94, 0]]),
    qTrack('Spine', [0, 0.1, 0.26], [[0.14, 0, 0], [0.34, 0, 0], [0.02, 0, 0]]),
    qTrack('ThighL', [0, 0.1, 0.26], [[-0.4, 0, 0], [-0.95, 0, 0], [0, 0, 0]]),
    qTrack('ShinL', [0, 0.1, 0.26], [[0.6, 0, 0], [1.28, 0, 0], [0.05, 0, 0]]),
    qTrack('ThighR', [0, 0.1, 0.26], [[-0.4, 0, 0], [-0.95, 0, 0], [0, 0, 0]]),
    qTrack('ShinR', [0, 0.1, 0.26], [[0.6, 0, 0], [1.28, 0, 0], [0.05, 0, 0]]),
    qTrack('UpperArmL', [0, 0.1, 0.26], [[-0.3, 0, 0.25], [0.25, 0, 0.35], [0, 0, 0.08]]),
    qTrack('UpperArmR', [0, 0.1, 0.26], [[-0.3, 0, -0.25], [0.25, 0, -0.35], [0, 0, -0.08]]),
  ]);

  const reload = new THREE.AnimationClip('reload', 1.1, [
    qTrack('Spine', [0, 0.3, 0.85, 1.1], [[0.04, 0, 0], [0.1, -0.1, 0], [0.08, -0.08, 0], [0.02, 0, 0]]),
    qTrack('UpperArmR', [0, 0.25, 0.8, 1.1], [[-1.1, 0, -0.1], [-0.85, -0.35, -0.15], [-0.95, -0.25, -0.12], [-1.1, 0, -0.05]]),
    qTrack('ForeArmR', [0, 0.25, 0.8, 1.1], [[-0.35, 0, 0], [-0.85, 0.25, 0], [-0.75, 0.15, 0], [-0.35, 0, 0]]),
    qTrack('UpperArmL', [0, 0.3, 0.55, 0.82, 1.1], [[-0.4, 0, 0.1], [0.15, 0.1, 0.2], [-0.88, 0.45, 0.1], [-1.02, 0.35, 0.08], [-0.45, 0.15, 0.08]]),
    qTrack('ForeArmL', [0, 0.3, 0.55, 0.82, 1.1], [[-0.5, 0, 0], [-0.35, 0, 0], [-1.05, -0.2, 0], [-0.9, -0.1, 0], [-0.45, 0, 0]]),
  ]);

  // 3-hit melee combo clips
  const melee1 = new THREE.AnimationClip('melee1', 0.34, [
    qTrack('Spine', [0, 0.1, 0.2, 0.34], [[0, 0.3, 0], [0.08, 0.45, 0], [0.14, -0.45, 0], [0, 0, 0]]),
    qTrack('UpperArmR', [0, 0.1, 0.2, 0.34], [[-0.5, 0, -0.2], [-0.7, -0.4, -0.5], [-1.52, 0.1, -0.1], [-0.2, 0, -0.08]]),
    qTrack('ForeArmR', [0, 0.1, 0.2, 0.34], [[-0.8, 0, 0], [-1.35, 0, 0], [-0.12, 0, 0], [-0.3, 0, 0]]),
    qTrack('UpperArmL', [0, 0.2, 0.34], [[-0.5, 0, 0.2], [0.2, 0, 0.25], [-0.1, 0, 0.08]]),
  ]);

  const melee2 = new THREE.AnimationClip('melee2', 0.34, [
    qTrack('Spine', [0, 0.1, 0.2, 0.34], [[0, -0.25, 0], [0.08, -0.42, 0], [0.14, 0.42, 0], [0, 0, 0]]),
    qTrack('UpperArmL', [0, 0.1, 0.2, 0.34], [[-0.5, 0, 0.2], [-0.65, 0.35, 0.45], [-1.52, -0.1, 0.1], [-0.2, 0, 0.08]]),
    qTrack('ForeArmL', [0, 0.1, 0.2, 0.34], [[-0.8, 0, 0], [-1.3, 0, 0], [-0.12, 0, 0], [-0.3, 0, 0]]),
    qTrack('UpperArmR', [0, 0.2, 0.34], [[-0.5, 0, -0.2], [0.2, 0, -0.25], [-0.1, 0, -0.08]]),
  ]);

  const meleeSwing = new THREE.AnimationClip('meleeSwing', 0.42, [
    qTrack('Spine', [0, 0.12, 0.26, 0.42], [[0.06, 0.55, 0], [0.1, 0.72, 0], [0.18, -0.68, 0], [0, 0, 0]]),
    qTrack('UpperArmR', [0, 0.12, 0.26, 0.42], [[-2.1, -0.2, -0.4], [-2.35, -0.35, -0.5], [-0.35, 0.55, -0.1], [-0.3, 0, -0.08]]),
    qTrack('ForeArmR', [0, 0.12, 0.26, 0.42], [[-0.5, 0, 0], [-0.65, 0, 0], [-0.18, 0, 0], [-0.25, 0, 0]]),
    qTrack('UpperArmL', [0, 0.12, 0.26, 0.42], [[-1.6, 0.4, 0.2], [-1.9, 0.5, 0.25], [-0.45, -0.2, 0.15], [-0.2, 0, 0.08]]),
  ]);

  const hit = new THREE.AnimationClip('hit', 0.28, [
    qTrack('Spine', [0, 0.09, 0.28], [[0, 0, 0], [-0.32, 0.22, 0.14], [0, 0, 0]]),
    qTrack('Head', [0, 0.09, 0.28], [[0, 0, 0], [-0.35, -0.18, 0], [0, 0, 0]]),
    qTrack('UpperArmL', [0, 0.09, 0.28], [[0, 0, 0.1], [-0.45, 0, 0.45], [0, 0, 0.08]]),
    qTrack('UpperArmR', [0, 0.09, 0.28], [[0, 0, -0.1], [-0.45, 0, -0.45], [0, 0, -0.08]]),
  ]);

  const death = new THREE.AnimationClip('death', 0.65, [
    pTrack('Hips', [0, 0.25, 0.5, 0.65], [[0, 0.94, 0], [0, 0.65, -0.25], [0, 0.2, -0.65], [0, 0.15, -0.78]]),
    qTrack('Hips', [0, 0.28, 0.55, 0.65], [[0, 0, 0], [-0.72, 0.15, 0.12], [-1.42, 0.22, 0.18], [-1.52, 0.24, 0.14]]),
    qTrack('Spine', [0, 0.35, 0.65], [[0, 0, 0], [-0.25, -0.12, 0.1], [0.06, -0.14, 0.12]]),
    qTrack('Head', [0, 0.4, 0.65], [[0, 0, 0], [-0.3, 0.25, 0.2], [0.1, 0.35, 0.28]]),
    qTrack('UpperArmL', [0, 0.35, 0.65], [[0, 0, 0.1], [-0.8, 0, 0.75], [-0.25, 0.15, 1.12]]),
    qTrack('ForeArmL', [0, 0.65], [[-0.2, 0, 0], [-0.45, 0, 0.2]]),
    qTrack('UpperArmR', [0, 0.35, 0.65], [[0, 0, -0.1], [-0.6, 0, -0.65], [-0.4, -0.2, -0.95]]),
    qTrack('ForeArmR', [0, 0.65], [[-0.2, 0, 0], [-0.35, 0, -0.25]]),
    qTrack('ThighL', [0, 0.4, 0.65], [[0, 0, 0], [-0.25, 0, 0.18], [0.08, 0, 0.22]]),
    qTrack('ShinL', [0, 0.4, 0.65], [[0.05, 0, 0], [0.55, 0, 0], [0.22, 0, 0]]),
    qTrack('ThighR', [0, 0.4, 0.65], [[0, 0, 0], [0.1, 0, -0.12], [-0.08, 0, -0.18]]),
    qTrack('ShinR', [0, 0.4, 0.65], [[0.05, 0, 0], [0.35, 0, 0], [0.32, 0, 0]]),
  ]);

  const drive = new THREE.AnimationClip('drive', 1.2, [
    pTrack('Hips', [0, 1.2], [[0, 0.56, 0], [0, 0.56, 0]]),
    qTrack('Spine', [0, 1.2], [[-0.1, 0, 0], [-0.1, 0, 0]]),
    qTrack('ThighL', [0, 1.2], [[-1.35, 0, 0.12], [-1.35, 0, 0.12]]),
    qTrack('ShinL', [0, 1.2], [[1.25, 0, 0], [1.25, 0, 0]]),
    qTrack('ThighR', [0, 1.2], [[-1.35, 0, -0.12], [-1.35, 0, -0.12]]),
    qTrack('ShinR', [0, 1.2], [[1.25, 0, 0], [1.25, 0, 0]]),
    qTrack('UpperArmL', [0, 1.2], [[-1.08, -0.15, 0.15], [-1.08, -0.15, 0.15]]),
    qTrack('ForeArmL', [0, 1.2], [[-0.45, 0, 0], [-0.45, 0, 0]]),
    qTrack('UpperArmR', [0, 1.2], [[-1.08, 0.15, -0.15], [-1.08, 0.15, -0.15]]),
    qTrack('ForeArmR', [0, 1.2], [[-0.45, 0, 0], [-0.45, 0, 0]]),
  ]);

  const ride = new THREE.AnimationClip('ride', 1.0, [
    pTrack('Hips', [0, 1.0], [[0, 0.72, -0.12], [0, 0.72, -0.12]]),
    qTrack('Spine', [0, 1.0], [[0.34, 0, 0], [0.34, 0, 0]]),
    qTrack('Chest', [0, 1.0], [[0.14, 0, 0], [0.14, 0, 0]]),
    qTrack('ThighL', [0, 1.0], [[-1.12, 0.18, 0.34], [-1.12, 0.18, 0.34]]),
    qTrack('ShinL', [0, 1.0], [[1.35, 0, 0], [1.35, 0, 0]]),
    qTrack('ThighR', [0, 1.0], [[-1.12, -0.18, -0.34], [-1.12, -0.18, -0.34]]),
    qTrack('ShinR', [0, 1.0], [[1.35, 0, 0], [1.35, 0, 0]]),
    qTrack('UpperArmL', [0, 1.0], [[-1.12, -0.1, 0.12], [-1.12, -0.1, 0.12]]),
    qTrack('ForeArmL', [0, 1.0], [[-0.42, 0, 0], [-0.42, 0, 0]]),
    qTrack('UpperArmR', [0, 1.0], [[-1.12, 0.1, -0.12], [-1.12, 0.1, -0.12]]),
    qTrack('ForeArmR', [0, 1.0], [[-0.42, 0, 0], [-0.42, 0, 0]]),
  ]);

  const enterVeh = new THREE.AnimationClip('enterVeh', 0.35, [
    pTrack('Hips', [0, 0.2, 0.35], [[0, 0.94, 0], [0, 0.78, 0.1], [0, 0.65, 0.2]]),
    qTrack('Spine', [0, 0.2, 0.35], [[0.1, 0, 0], [0.28, -0.25, 0], [0.18, -0.15, 0]]),
    qTrack('UpperArmL', [0, 0.18, 0.35], [[-0.3, 0, 0.1], [-1.15, -0.2, 0.2], [-0.85, 0, 0.15]]),
    qTrack('ThighL', [0, 0.35], [[-0.3, 0, 0], [-1.0, 0, 0.15]]),
    qTrack('ShinL', [0, 0.35], [[0.3, 0, 0], [1.1, 0, 0]]),
  ]);

  _clips = {
    idle, walk, run, sprint, crouchIdle, crouchWalk,
    jumpStart, jumpAir, jumpLand, reload,
    melee1, melee2, meleeSwing, hit, death, drive, ride, enterVeh,
  };
  return _clips;
}
