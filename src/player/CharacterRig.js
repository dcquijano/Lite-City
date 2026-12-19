import * as THREE from 'three';

const _c = new THREE.Color();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

/**
 * Bone indices for the 17-bone humanoid rig (real-world 1.80 m scale).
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
  { name: 'FootL', parent: 10, pos: [0, -0.38, 0] },
  { name: 'FootR', parent: 12, pos: [0, -0.38, 0] },
  { name: 'Eyes', parent: 4, pos: [0, 0.074, 0.10] },
];

export const SWAT_OUTFIT = {
  id: 'swat', style: 'swat', skin: 0xc68a64, hair: 0x151515, hairStyle: 'short',
  shirt: 0x243045, pants: 0x1f2a3c, shoes: 0x15181f, hat: 'swatHelmet', hatColor: 0x343e50,
  build: [1.08, 1.04], shorts: false, backpack: true,
};
export const ARMY_OUTFIT = {
  id: 'army', style: 'army', skin: 0x9a6a46, hair: 0x271b12, hairStyle: 'short',
  shirt: 0x687549, pants: 0x58673b, shoes: 0x725638, hat: 'armyHelmet', hatColor: 0x7d8654,
  build: [1.1, 1.06], shorts: false, backpack: true,
};

/** Six+ distinct civilian & law-enforcement NPC archetype presets. */
export const NPC_VARIANTS = [
  { id: 'casual', style: 'tee', hairStyle: 'short', build: [1.0, 1.0], shorts: false, backpack: false },
  { id: 'business', style: 'blazer', hairStyle: 'quiff', build: [1.02, 1.03], shorts: false, backpack: false },
  { id: 'athletic', style: 'hoodie', hairStyle: 'ponytail', build: [0.96, 0.98], shorts: true, backpack: false },
  { id: 'worker', style: 'vest', hairStyle: 'short', build: [1.06, 1.02], shorts: false, backpack: false },
  { id: 'beach', style: 'tank', hairStyle: 'long', build: [0.95, 0.97], shorts: true, backpack: false },
  { id: 'street', style: 'jacket', hairStyle: 'short', build: [1.0, 1.0], shorts: false, backpack: true },
  { id: 'police', style: 'police', hairStyle: 'short', build: [1.03, 1.02], shorts: false, backpack: false },
  SWAT_OUTFIT, ARMY_OUTFIT,
];

/** Small geometry builder that records skinIndex & skinWeight per vertex. */
class SkinnedGeoBuilder {
  constructor(skin, hair) {
    this.skin = skin;
    this.hair = hair;
    this.surface = [];
    this.pos = [];
    this.col = [];
    this.si = [];
    this.sw = [];
    this.idx = [];
  }

  vertex(x, y, z, b0, b1 = 0, w1 = 0, shade = 1) {
    this.pos.push(x, y, z);
    this.col.push(_c.r * shade, _c.g * shade, _c.b * shade);
    this.surface.push(this.kind);
    this.si.push(b0, b1, 0, 0);
    this.sw.push(1 - w1, w1, 0, 0);
  }

  quad(p0, p1, p2, p3, color, bone) {
    _c.set(color);
    this.kind = 0;
    const base = this.pos.length / 3;
    for (const p of [p0, p1, p2, p3]) this.vertex(...p, bone);
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // Connected elliptical cross sections. Intermediate rings share normals and blend
  // the two neighboring joints, so flexing a knee or elbow leaves no open seam.
  profile(rows, color, bone, segments = 12, camo = false) {
    _c.set(color);
    this.kind = color === this.skin ? 1 : color === this.hair ? 2 : 0;
    const start = this.pos.length / 3;
    for (const [y, rx, rz, z = 0, x = 0, other = 0, weight = 0, tint = 1] of rows) {
      const base = this.pos.length / 3;
      for (let i = 0; i < segments; i++) {
        const angle = (i / segments) * Math.PI * 2;
        const px = x + rx * Math.sin(angle), pz = z + rz * Math.cos(angle);
        if (camo) {
          // Fixed to the rest pose so the cloth pattern follows the joints.
          const patch = Math.sin(27 * px - 23 * y + 16 * pz) + Math.cos(37 * y + 31 * pz + 8 * px);
          _c.set(patch < -0.75 ? 0x334229 : patch > 1.15 ? 0xaea472 : patch > 0.45 ? 0x665033 : color);
        }
        this.vertex(px, y, pz, bone, other, weight, tint);
        if (base === start) continue;
        const a = base + i, b = base + (i + 1) % segments;
        this.idx.push(a - segments, b - segments, a, b - segments, b, a);
      }
    }
    const top = this.pos.length / 3 - segments;
    for (let i = 1; i < segments - 1; i++) {
      this.idx.push(start, start + i + 1, start + i, top, top + i, top + i + 1);
    }
  }

  oval(x, y, z, w, h, d, color, bone, n = 8) {
    this.profile([[-1, 0.1], [-0.63, 0.78], [0, 1], [0.63, 0.78], [1, 0.1]]
      .map(([a, r]) => [y + a * h, r * w, r * d, z, x]), color, bone, n);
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
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('surfaceType', new THREE.Uint8BufferAttribute(this.surface, 1));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

function shade(hex, mul) {
  _c.set(hex).multiplyScalar(mul);
  return _c.getHex();
}

// Helmet, ear defenders and goggles are part of the head mesh, including
// when a player pairs the helmet with a different shirt at Urban Threads.
function tacticalHelmet(b, outfit, army) {
  const shell = outfit.hatColor, strap = army ? 0x343823 : 0x141b27;
  if (!army) {
    b.profile([[1.49, 0.086, 0.075], [1.58, 0.072, 0.067], [1.64, 0.07, 0.07, 0, 0, 4, 0.6]], strap, 3);
    b.profile([[1.59, 0.05, 0.063, 0.031], [1.623, 0.076, 0.094, 0.017],
      [1.675, 0.091, 0.114, 0.011], [1.745, 0.097, 0.107]], 0x202736, 4, 16);
    b.box(0, 1.677, 0.102, 0.179, 0.06, 0.052, 0x0e121c, 4);
    b.box(0, 1.687, 0.127, 0.159, 0.04, 0.009, 0x345271, 4);
    b.box(0, 1.718, 0.132, 0.152, 0.008, 0.002, 0x92bfda, 4);
  }
  b.profile([[1.731, 0.114, 0.136], [1.778, 0.109, 0.132], [1.823, 0.088, 0.107],
    [1.854, 0.044, 0.062]], shell, 4, 16, army);
  b.profile([[1.728, 0.118, 0.141], [1.747, 0.117, 0.14]], strap, 4, 16);
  for (const s of [-1, 1]) {
    b.oval(s * 0.097, 1.691, -0.002, 0.025, 0.056, 0.045, strap, 4);
    b.oval(s * 0.114, 1.691, -0.002, 0.014, 0.041, 0.034, shell, 4);
  }
  if (army) {
    b.box(0, 1.749, 0.117, 0.16, 0.051, 0.028, strap, 4);
    for (const s of [-1, 1]) b.box(s * 0.038, 1.758, 0.132, 0.065, 0.033, 0.008, 0xb97a33, 4);
  } else {
    b.box(0, 1.743, 0.131, 0.051, 0.05, 0.025, strap, 4);
  }
}

// Stencilled patches face outward on both the vest and the pack. Building
// these from quads keeps the entire outfit on the same skinned draw call.
const STENCILS = {
  S: ['111', '100', '111', '001', '111'], W: ['101', '101', '101', '111', '101'],
  A: ['111', '101', '111', '101', '101'], T: ['111', '010', '010', '010', '010'],
  R: ['111', '101', '111', '110', '101'], M: ['101', '111', '101', '101', '101'],
  Y: ['101', '101', '111', '010', '010'],
};
function unitPatch(b, face, army) {
  const name = army ? 'ARMY' : 'SWAT', ink = army ? 0xf5db9a : 0xe1f1ff;
  const z = face > 0 ? 0.179 : -0.272;
  b.box(0, 1.353, z - face * 0.01, 0.242, 0.094, 0.017, army ? 0x413f2b : 0x101926, 2);
  for (let i = 0; i < name.length; i++) {
    STENCILS[name[i]].forEach((row, j) => {
      for (const { index, 0: run } of row.matchAll(/1+/g)) {
        const x = face * 0.014 * (i * 4 + index - 7.5), end = x + face * run.length * 0.014;
        const y = 1.365 + (4 - j) * 0.014;
        b.quad([x, y, z], [end, y, z], [end, y + 0.014, z], [x, y + 0.014, z], ink, 2);
      }
    });
  }
}

function plateCarrier(b, army, backpack) {
  const plate = army ? 0x777447 : 0x363f50, trim = army ? 0x494b2f : 0x1b2430;
  const webbing = army ? 0xaba173 : 0x515e70;
  b.profile([[1.113, 0.193, 0.136], [1.148, 0.204, 0.149], [1.352, 0.221, 0.155],
    [1.43, 0.216, 0.146], [1.477, 0.163, 0.123]], plate, 2, 16);
  b.box(0, 1.155, 0.134, 0.311, 0.305, 0.054, plate, 2);
  for (const s of [-1, 1]) {
    b.box(s * 0.122, 1.414, 0, 0.059, 0.119, 0.23, trim, 2);
    b.box(s * 0.143, 0.955, 0.095, 0.081, 0.112, 0.071, trim, 0);
    b.box(s * 0.145, 1.13, 0.163, 0.021, 0.217, 0.014, webbing, 2);
  }
  for (const x of [-0.084, 0, 0.084]) {
    b.box(x, 1.16, 0.177, 0.075, 0.142, 0.055, trim, 2);
    b.box(x, 1.234, 0.206, 0.072, 0.052, 0.012, webbing, 2);
  }
  unitPatch(b, 1, army);
  if (backpack) {
    b.box(0, 1.114, -0.19, 0.292, 0.361, 0.141, trim, 2);
    b.box(0, 1.143, -0.278, 0.251, 0.16, 0.062, plate, 2);
    for (const s of [-1, 1]) b.box(s * 0.082, 1.148, -0.311, 0.025, 0.149, 0.012, webbing, 2);
    unitPatch(b, -1, army);
  }
}

function sculptHead(b, outfit, skin, hair, mira) {
  if (outfit.hat === 'swatHelmet') return tacticalHelmet(b, outfit, false);
  const jaw = mira ? 0.059 : 0.068;
  const stubble = outfit.driver === 'kai';
  const contour = shade(skin, 0.74);
  b.profile([[1.488, 0.077, 0.069], [1.557, 0.063, 0.059, -0.005],
    [1.642, 0.06, 0.057, -0.002, 0, 4, 0.51]], contour, 3);
  // Shape the jaw, cheekbones, brow and skull in one smooth surface.
  b.profile([[1.595, 0.029, 0.04, 0.053, 0, 0, 0, stubble ? 0.27 : 0.73],
    [1.607, 0.046, 0.069, 0.033, 0, 0, 0, stubble ? 0.41 : 0.95],
    [1.635, jaw, 0.085, 0.019, 0, 0, 0, stubble ? 0.75 : 1],
    [1.667, 0.078, 0.093, 0.011], [1.685, 0.084, 0.101, 0.005],
    [1.704, 0.085, 0.099, 0.002, 0, 0, 0, 0.84], [1.722, 0.086, 0.105, 0.001],
    [1.749, 0.086, 0.102], [1.781, 0.08, 0.091], [1.804, 0.061, 0.069],
    [1.821, 0.019, 0.025]], skin, 4, 20);
  b.profile([[1.656, 0.008, 0.008, 0.104], [1.662, 0.016, 0.015, 0.11],
    [1.669, 0.015, 0.016, 0.112], [1.69, 0.01, 0.012, 0.105],
    [1.722, 0.01, 0.007, 0.099]], skin, 4, 10);
  const lips = mira ? 0xa44248 : shade(skin, 0.61);
  b.oval(0, 1.633, 0.104, 0.021, 0.005, 0.005, lips, 4);
  b.oval(0, 1.638, 0.104, 0.023, 0.002, 0.005, 0x602d29, 4);
  for (const side of [1, -1]) {
    const x = side * 0.033;
    b.oval(side * 0.085, 1.677, -0.003, 0.014, 0.029, 0.017, skin, 4);
    b.oval(side * 0.094, 1.68, 0.005, 0.005, 0.017, 0.008, contour, 4);
    if (mira) b.oval(side * 0.092, 1.652, 0.006, 0.006, 0.008, 0.007, 0xffc14b, 4);
    b.oval(0.012 * side, 1.66, 0.117, 0.004, 0.002, 0.003, contour, 4, 6);
    b.oval(x, 1.704, 0.094, 0.02, 0.0084, 0.0065, 0xe6d9c9, 16, 10);
    b.oval(x, 1.704, 0.10, 0.0067, 0.007, 0.003, mira ? 0x524536 : 0x41271c, 16);
    b.oval(x, 1.704, 0.102, 0.0036, 0.0046, 0.002, 0x19141a, 16);
    b.oval(x + 0.002, 1.707, 0.104, 0.0018, 0.0017, 0.001, 0xffffff, 16, 5);
    b.oval(x, 1.712, 0.096, 0.018, 0.0023, 0.004, hair, 16);
    b.oval(x, 1.725, 0.098, 0.022, mira ? 0.004 : 0.006, 0.005, hair, 4);
    b.oval(side * 0.054, 1.721, 0.083, 0.011, 0.004, 0.006, hair, 4);
    if (stubble) b.oval(side * 0.012, 1.646, 0.104, 0.014, 0.0048, 0.004, shade(hair, 1.65), 4);
    b.oval(side * 0.079, 1.739, 0.012, 0.013, 0.046, 0.047, hair, 4);
  }
  b.oval(0, 1.749, -0.047, 0.091, 0.082, 0.075, hair, 4, 14);
  if (outfit.hat === 'armyHelmet') return tacticalHelmet(b, outfit, true);
  const hat = outfit.hat && outfit.hat !== 'none';
  b.profile([[1.756, 0.089, 0.109, -0.002], [1.788, 0.092, 0.113],
    [1.822, 0.071, 0.08, -0.002, 0, 0, 0, 1.12], [1.834, 0.035, 0.044]], hat ? outfit.hatColor : hair, 4, 16);
  if (mira && !hat) {
    b.oval(0.028, 1.789, 0.071, 0.066, 0.047, 0.048, hair, 4, 12);
    b.oval(0.068, 1.768, 0.054, 0.034, 0.049, 0.048, hair, 4, 10);
  }
  if (hat) {
    b.profile([[1.747, 0.095, 0.111], [1.769, 0.095, 0.113]], shade(outfit.hatColor, 0.8), 4);
    if (outfit.hat !== 'beanie') b.oval(0, 1.75, 0.104, 0.09, 0.007, 0.073, outfit.hatColor, 4);
  } else {
    const quiff = outfit.hairStyle === 'quiff';
    for (let i = -3; i <= 3; i++) {
      const x = i * 0.021;
      b.oval(x, 1.791 - x * 0.19, 0.057 - Math.abs(x) * 0.49,
        0.031, quiff ? 0.052 : 0.039, 0.062, shade(hair, 1 + i * 0.072), 4);
    }
  }
  if (outfit.hairStyle === 'ponytail' || outfit.hairStyle === 'long') {
    for (const side of [-1, 1]) {
      b.oval(side * 0.078, 1.757, -0.028, 0.026, 0.068, 0.075, hair, 4);
      b.oval(side * 0.083, 1.712, 0.041, 0.009, 0.053, 0.012, shade(hair, 1.37), 4);
    }
    const width = outfit.hairStyle === 'long' ? 0.093 : 0.041;
    b.oval(0, 1.773, -0.116, width, 0.045, 0.046, hair, 4);
    b.profile([[1.475, width * 0.43, 0.022, -0.184, 0.022], [1.56, width, 0.041, -0.186, 0.013],
      [1.69, width * 1.1, 0.048, -0.153], [1.767, width, 0.041, -0.126]], hair, 4);
  }
}

/** Build the sculpted, rigged humanoid BufferGeometry for an outfit + archetype variant. */
export function buildCharacterGeometry(outfit) {
  const skin = outfit.skin ?? 0xe0ac86;
  const hair = outfit.hair ?? 0x2b1d14;
  const b = new SkinnedGeoBuilder(skin, hair);
  const shirt = outfit.shirt ?? 0xf2f2f2;
  const pants = outfit.pants ?? 0x2f4d80;
  const shoes = outfit.shoes ?? 0x1c1c1c;
  const style = outfit.style || 'tee';
  const army = style === 'army', tactical = army || style === 'swat';
  const cargo = outfit.cargo ?? (tactical ? style : false);
  const medic = style === 'paramedic';
  const glove = medic ? 0x4bbde2 : tactical ? (army ? 0x49432c : 0x151920) : skin;
  const shorts = !!outfit.shorts;
  const shirtDark = shade(shirt, 0.78);
  const pantsDark = shade(pants, 0.82);

  const mira = outfit.driver === 'mira';
  const innerShirt = style === 'blazer' ? 0xf2f4f8 : 0xf2eada;
  const waist = mira ? 0.142 : 0.168;
  b.profile([[0.829, 0.128, 0.09], [0.875, 0.183, 0.127, -0.009],
    [0.945, 0.189, 0.125], [1.025, 0.167, 0.115]], pants, 0, 16, cargo === 'army');
  b.profile([[0.96, 0.19, 0.127], [0.998, 0.18, 0.124]], 0x282326, 0, 16);
  b.box(0, 0.967, 0.126, 0.055, 0.026, 0.008, 0xbaa888, 0);
  const torso = [
    [0.992, 0.183, 0.126, 0, 0, 0, 0.9, 0.72],
    [1.017, 0.187, 0.128, 0, 0, 0, 0.82], [1.036, 0.182, 0.123, 0, 0, 0, 0.66, 0.72],
    [1.064, 0.187, 0.127, 0, 0, 0, 0.47], [1.13, waist, 0.108],
    [1.23, waist + 0.008, 0.113, 0, 0, 2, 0.47],
    [1.345, mira ? 0.19 : 0.207, 0.134, 0.004, 0, 2, 0.93],
    [1.419, 0.218, 0.13, 0.003, 0, 2, 1], [1.478, 0.236, 0.109, 0, 0, 2, 1],
    [1.507, 0.207, 0.095, 0, 0, 2, 1], [1.547, 0.091, 0.079, 0, 0, 2, 1, 0.78],
  ];
  b.profile(torso, shirt, 1, 20, army);
  b.profile([[1.525, 0.116, 0.089], [1.549, 0.095, 0.082]], shirtDark, 2, 16);
  // Variant chest garments (lapels, ties, vests, hoodie pocket, backpack, police badge)
  if (style === 'blazer') {
    b.box(0, 1.15, 0.122, 0.09, 0.33, 0.03, innerShirt, 2); // dress shirt front
    b.box(0, 1.18, 0.138, 0.035, 0.26, 0.015, 0x8f242c, 2); // necktie
    b.box(0.08, 1.32, 0.126, 0.06, 0.18, 0.025, shirtDark, 2); // lapels
    b.box(-0.08, 1.32, 0.126, 0.06, 0.18, 0.025, shirtDark, 2);
  } else if (style === 'jacket') {
    const panel = (scale, color) => b.profile(torso.slice(0, -1).map(([y, , r, z = 0, x, other, weight]) =>
      [y, (y > 1.38 ? 0.067 : 0.044) * scale, 0.008, z + r + 0.002 - 0.003 * scale, 0, other, weight]), color, 1, 8);
    panel(1.17, 0xb69158);
    panel(1, innerShirt);
    b.profile([[1.495, 0.131, 0.106], [1.567, 0.108, 0.091, -0.014]], shirtDark, 2);
    for (const side of [-1, 1]) {
      b.box(side * 0.12, 1.35, 0.11, 0.083, 0.018, 0.013, shirtDark, 2);
      b.oval(side * 0.12, 1.355, 0.119, 0.005, 0.005, 0.004, 0xe7b775, 2);
    }
  } else if (style === 'hoodie') {
    b.box(0, 1.46, -0.09, 0.24, 0.1, 0.14, shirtDark, 2); // folded hood at back
    b.box(0, 1.02, 0.126, 0.22, 0.11, 0.03, shirtDark, 1); // front kangaroo pocket
  } else if (style === 'vest') {
    // High-vis reflective silver/lime bands on work vest
    b.box(0, 1.12, 0.136, 0.36, 0.04, 0.02, 0xe8edf2, 1);
    b.box(0, 1.3, 0.138, 0.38, 0.04, 0.02, 0xe8edf2, 2);
    b.box(0, 1.12, -0.136, 0.36, 0.04, 0.02, 0xe8edf2, 1);
    b.box(0, 1.3, -0.138, 0.38, 0.04, 0.02, 0xe8edf2, 2);
  } else if (style === 'paramedic') {
    const lime = 0xe2fa4c, navy = 0x132e44;
    // Reflective tape, two-way radio, glove pouch and rescue patch.
    for (const z of [-.135, .135]) {
      b.box(0, 1.135, z, .317, .038, .014, lime, 1);
      b.box(0, 1.184, z, .322, .017, .014, 0xe2edf2, 1);
    }
    b.box(-.112, 1.353, .126, .07, .103, .05, navy, 2);
    b.box(-.134, 1.441, .125, .012, .076, .011, navy, 2);
    b.box(-.112, 1.409, .155, .053, .021, .008, lime, 2);
    b.box(.136, .961, .105, .086, .083, .061, navy, 0);
    for (const face of [-1, 1]) {
      const x = face < 0 ? 0 : .094, w = face < 0 ? .174 : .087;
      b.box(x, 1.38 - w*.6, face*.143, w*1.34, w*1.2, .03, navy, 2);
      b.box(x, 1.38 - w*.16, face*.159, w, w*.32, .01, lime, 2);
      b.box(x, 1.38 - w*.5, face*.159, w*.32, w, .01, lime, 2);
    }
  } else if (style === 'police') {
    b.box(0.09, 1.36, 0.136, 0.05, 0.055, 0.015, 0xe8c448, 2); // badge
    b.box(0, 1.24, 0.136, 0.032, 0.22, 0.015, 0x10141c, 2); // tie
    b.box(0.15, 0.97, 0.08, 0.06, 0.08, 0.06, 0x16181c, 0); // duty belt pouch
    b.box(-0.15, 0.97, 0.08, 0.06, 0.08, 0.06, 0x16181c, 0);
  } else if (tactical) {
    plateCarrier(b, army, outfit.backpack);
  }
  if (outfit.backpack && !tactical) {
    b.box(0, 1.12, -0.19, 0.28, 0.34, 0.14, 0x3a4654, 2);
  }

  sculptHead(b, outfit, skin, hair, mira);
  for (const side of [1, -1]) {
    const upper = side === 1 ? 5 : 7, elbow = upper + 1;
    const x = side * 0.24, shoulder = side * (mira ? 0.192 : 0.205);
    const long = medic || tactical || ['blazer', 'hoodie', 'jacket'].includes(style);
    const sleeve = long ? shirt : skin;
    b.profile([[0.941, 0.032, 0.038, 0, x], [1.02, 0.039, 0.044, 0, x],
      [1.125, 0.057, 0.061, -0.004, x], [1.175, 0.056, 0.056, -0.009, x, upper, 0.16],
      [1.22, 0.052, 0.055, -0.008, x, upper, 0.5, 0.76], [1.27, 0.057, 0.064, 0, x, upper, 0.88],
      [1.36, 0.058, 0.067, 0, x, upper, 1],
      ...(style === 'tank' ? [[1.45, 0.068, 0.078, 0, shoulder, upper, 1],
        [1.503, 0.044, 0.062, 0, shoulder, upper, 1]] : [])], sleeve, elbow, 12, army);
    if (style !== 'tank') {
      b.profile([[1.318, 0.065, 0.073, 0, x, 0, 0, 0.76], [1.33, 0.068, 0.076, 0, x],
        [1.38, 0.071, 0.079, 0, x], [1.44, 0.077, 0.089, 0, shoulder + side * 0.016, 2, 0.13],
        [1.48, 0.072, 0.081, 0, shoulder, 2, 0.31],
        [1.511, 0.036, 0.055, 0, shoulder - 0.023 * side, 2, 0.64]], shirt, upper, 12, army);
    }
    if (medic) {
      b.profile([[1.335,.07,.079,0,x], [1.374,.075,.083,0,x]], 0xe2fa4c, upper);
    }
    if (long || side === 1) {
      b.profile([[0.959, 0.039, 0.046, 0, x], [1, 0.043, 0.047, 0, x]], long ? shirtDark : 0x392c27, elbow);
      if (side === 1 && !tactical) b.oval(x + 0.041, 0.978, 0, 0.01, 0.022, 0.022, 0xdeaf62, elbow);
    }
    b.oval(x, 0.916, 0.004, 0.033, 0.063, 0.044, glove, elbow);
    b.oval(x - side * 0.023, 0.893, 0.041, 0.015, 0.039, 0.017, glove, elbow, 6);
    for (let k = 0; k < 4; k++) {
      b.oval(x, 0.849, 0.031 - k * 0.018, 0.018, k === 3 ? 0.028 : 0.038, 0.011, glove, elbow, 6);
    }

    const leg = side === 1 ? 9 : 11, shin = leg + 1, foot = side === 1 ? 14 : 15;
    const lx = side * 0.105;
    b.profile([[0.097, 0.049, 0.052, 0, lx], [0.151, 0.058, 0.062, 0, lx, 0, 0, 0.77],
      [0.17, 0.061, 0.064, 0, lx], [0.213, 0.055, 0.064, 0, lx],
      [0.32, 0.069, 0.079, -0.011, lx], [0.407, 0.066, 0.075, 0, lx, leg, 0.1],
      [0.448, 0.073, 0.078, 0.008, lx, leg, 0.36, 0.81], [0.48, 0.075, 0.079, 0.008, lx, leg, 0.65],
      [0.531, 0.076, 0.085, 0, lx, leg, 0.99], [0.68, 0.088, 0.099, 0, lx, leg, 1],
      [0.814, 0.101, 0.115, 0, lx, leg, 1], [0.933, 0.097, 0.115, 0, lx, leg, 1]],
    shorts ? skin : pants, shin, 12, cargo === 'army');
    if (cargo) {
      const pads = cargo === 'army' ? 0x4f452b : 0x161e2a;
      b.oval(lx, 0.455, 0.07, 0.072, 0.091, 0.043, pads, shin);
      b.box(side * 0.192, 0.628, 0, 0.06, 0.147, 0.152, pantsDark, leg);
      b.box(side * 0.216, 0.735, 0, 0.025, 0.045, 0.155, pads, leg);
    }
    if (medic) {
      b.profile([[.223,.068,.078,0,lx], [.265,.07,.081,-.006,lx]], 0xe2fa4c, shin);
    }
    if (shorts) b.profile([[0.56, 0.097, 0.107, 0, lx], [0.805, 0.105, 0.125, 0, lx],
      [0.944, 0.1, 0.12, 0, lx]], pants, leg);
    else b.profile([[0.122, 0.06, 0.066, 0, lx], [0.16, 0.064, 0.069, 0, lx]], pantsDark, shin);
    const boots = outfit.boots ?? tactical;
    if (boots) b.profile([[0.086, 0.065, 0.072, 0, lx], [0.223, 0.068, 0.078, 0, lx]], shoes, shin);
    b.profile([[0.008, 0.062, 0.139, 0.054, lx], [0.035, 0.068, 0.147, 0.054, lx]], boots ? 0x15161a : 0xdad7ca, foot);
    b.profile([[0.033, 0.068, 0.146, 0.054, lx], [0.067, 0.067, 0.14, 0.055, lx],
      [0.087, 0.064, 0.115, 0.037, lx], [0.129, 0.058, 0.068, 0, lx]], shoes, foot);
    for (let k = 0; k < 3; k++) b.box(lx, 0.105 - k * 0.009, 0.09 + k * 0.019, 0.06, 0.007, 0.009, boots ? 0x454036 : 0xece6d6, foot);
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

// Two bars of side steps and a mirrored arm wave at 120 BPM.
function danceClip(name,mirror) {
  const times=Array.from({length:33},(_,i)=>i/8);
  const pose=fn=>times.map(t=>fn(mirror*Math.sin(t*Math.PI), Math.cos(t*2*Math.PI), Math.sin(t*Math.PI/2)));
  const tracks=[
    pTrack('Hips',times,pose((s,b)=>[.125*s,.906-.034*b,.025*b])),
    qTrack('Hips',times,pose((s,b)=>[.075+.035*b,.25*s,-.12*s])),
    qTrack('Chest',times,pose((s,b,w)=>[.065*b,-.42*s+.12*w,.22*s])),
    qTrack('Head',times,pose((s,b,w)=>[.13*b,.24*w,-.12*s])),
  ];
  for(const sign of [-1,1]) {
    const side=sign>0?'L':'R';
    const swing=(s,w)=>Math.max(0,sign*(mirror===1?w:s));
    tracks.push(
      qTrack('UpperArm'+side,times,pose((s,b,w)=>[-.45-.32*b,.1*s,sign*(.63+1.83*swing(s,w))])),
      qTrack('ForeArm'+side,times,pose((s,b,w)=>[-.91+.47*s*sign,.3*w,.21*sign*b])),
      qTrack('Thigh'+side,times,pose((s,b)=>[-.16-.22*Math.max(0,s*sign)-.12*b,0,.19*sign-.12*s])),
      qTrack('Shin'+side,times,pose((s,b)=>[.26+.36*Math.max(0,s*sign)+.19*b,0,0])),
      qTrack('Foot'+side,times,pose((s,b)=>[-.1-.07*b,.085*s*sign,0]))
    );
  }
  return new THREE.AnimationClip(name,4,tracks);
}

// Breaststroke: reach, wide pull, gather, frog kick, glide. The neck counters
// the body's pitch so the face stays above the water during the glide.
function diveCycle() {
  const t = [0,.23,.46,.69,.92];
  const tracks = [
    pTrack('Hips', t, [1,1.03,1,1.03,1].map(y=>[0,y,0])),
    qTrack('Hips', t, [1.54,1.49,1.54,1.49,1.54].map((a,i)=>[a,0,.08*Math.cos(i*Math.PI/2)])),
    qTrack('Chest', t, t.map(()=>[-.22,0,0])),
    qTrack('Neck', t, t.map(()=>[-.55,0,0])),
    qTrack('Head', t, t.map(()=>[-.55,0,0])),
  ];
  for (const s of [-1,1]) {
    const side = s>0?'L':'R';
    const kick = [s,0,-s,0,s];
    tracks.push(
      qTrack('UpperArm'+side,t,kick.map(k=>[-2.72+.14*k,0,s*.18])),
      qTrack('ForeArm'+side,t,kick.map(k=>[-.22-.09*k,0,-s*.1])),
      qTrack('Thigh'+side,t,kick.map(k=>[-.11+k*.31,0,s*.1])),
      qTrack('Shin'+side,t,[0,s,0,-s,0].map(k=>[.31+k*.28,0,0])),
      qTrack('Foot'+side,t,kick.map(k=>[.64-.19*k,0,0]))
    );
  }
  return new THREE.AnimationClip('dive',.92,tracks);
}

function swimCycle(moving) {
  const duration=moving ? 1.16 : 1.8;
  const t=[0,.27,.48,.72,1].map(k=>duration*k);
  const pitch=moving ? [1.18,.94,.7,.95,1.18] : [.14,.18,.12,.16,.14];
  const tracks=[
    pTrack('Hips',t,[0,.03,.055,.02,0].map(y=>[0,(moving?1.06:.94)+y,0])),
    qTrack('Hips',t,pitch.map(a=>[a,0,0])),
    qTrack('Spine',t,pitch.map(a=>[-a*.18,0,0])),
    qTrack('Chest',t,pitch.map(a=>[-a*.14,0,0])),
    qTrack('Neck',t,pitch.map(a=>[-a*.34,0,0])),
    qTrack('Head',t,pitch.map(a=>[-a*.34,0,0])),
  ];
  for(const s of [-1,1]) {
    const side=s>0?'L':'R';
    const reach=moving ? -2.38 : -1.25, width=moving ? .14 : .87;
    tracks.push(
      qTrack('UpperArm'+side,t,[[reach,0,s*width],[-1.93,0,s*1.18],[-.47,0,s*.65],
        [-1.5,0,s*.24],[reach,0,s*width]]),
      qTrack('ForeArm'+side,t,[[-.08,0,0],[-.34,0,0],[-1.72,0,-s*.6],[-.9,0,-s*.26],[-.08,0,0]]),
      qTrack('Thigh'+side,t,[[0,0,s*.07],[-.12,0,s*.16],[-.64,0,s*.41],[-.18,0,s*.45],[0,0,s*.07]]),
      qTrack('Shin'+side,t,[[.07,0,0],[.42,0,0],[1.64,0,0],[.52,0,0],[.07,0,0]]),
      qTrack('Foot'+side,t,[[.52,0,0],[.23,0,0],[-.32,s*.4,0],[.26,0,0],[.52,0,0]])
    );
  }
  return new THREE.AnimationClip(moving?'swim':'tread',duration,tracks);
}

function buildWalkCycle(name, dur, stride, knee, armSwing, lean, bounce, hipY = 0.94) {
  const t = [0, dur * 0.25, dur * 0.5, dur * 0.75, dur];
  const s = stride, a = armSwing;
  return new THREE.AnimationClip(name, dur, [
    pTrack('Hips', t, [
      [0, hipY, 0], [0.018, hipY + bounce, 0], [0, hipY, 0], [-0.018, hipY + bounce, 0], [0, hipY, 0],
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
    qTrack('FootL', t, [[0.07, 0, 0], [-0.09, 0, 0], [0.23, 0, 0], [-0.24, 0, 0], [0.07, 0, 0]]),
    qTrack('FootR', t, [[0.23, 0, 0], [-0.24, 0, 0], [0.07, 0, 0], [-0.09, 0, 0], [0.23, 0, 0]]),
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

// Civilian gestures keep both feet planted. The wrists follow the shoulders
// and elbows, with the head and chest leading each change of direction.
function streetClips() {
  const clips = {};
  const rest = [0, 0, 0];
  const left = [0, 0, .09], right = [0, 0, -.09], elbow = [-.16, 0, 0];
  function gesture(name, times, poses) {
    const tracks = Object.entries(poses).map(([bone, keys]) => qTrack(bone, times, keys));
    clips[name] = new THREE.AnimationClip(name, times.at(-1), tracks);
  }

  gesture('chat', [0, .32, .61, .96, 1.24, 1.6, 2.1, 2.6], {
    Chest: [rest, [.06,.1,.02], [.05,.16,.03], [.02,.12,0], [.03,.05,0], [.05,-.12,-.04], [.03,-.1,0], rest],
    Head: [rest, [-.06,-.07,0], [.15,-.12,-.04], [.04,-.11,0], [-.03,0,.02], [.03,.08,.06], [.14,.08,0], rest],
    UpperArmR: [right, [-.31,0,-.17], [-.43,0,-.32], [-.28,0,-.28], [-.5,0,-.18], [-.2,0,-.11], right, right],
    ForeArmR: [elbow, [-1.34,0,.31], [-1.62,0,.45], [-1.23,0,.14], [-1.3,0,.33], [-.74,0,.12], elbow, elbow],
    UpperArmL: [left, [.06,0,.14], [.04,0,.09], left, [-.17,0,.16], [-.41,0,.33], [-.3,0,.22], left],
    ForeArmL: [elbow, elbow, elbow, [-.43,0,-.08], [-.82,0,-.12], [-1.62,0,-.32], [-1.3,0,-.26], elbow],
  });

  // The shins stay planted as the medic shifts weight over the patient.
  // Counter-rotate the shoulders as the spine flexes to keep both hands low.
  const t = [0, .32, .66, .98, 1.33, 1.68, 2.1, 2.48, 2.8];
  const pulse = [0, 1, 0, 1, 0, 1, .2, -.3, 0];
  const treatment = [
    pTrack('Hips', [0, 2.8], [[0,.444,0], [0,.444,0]]),
    qTrack('Hips', [0, 2.8], [[.36,0,0], [.36,0,0]]),
    qTrack('Spine', t, pulse.map(a => [.55+.085*a, 0, 0])),
    qTrack('Chest', t, pulse.map(a => [.23+.035*a, 0, 0])),
    qTrack('Head', t, pulse.map((a,i) => [.18-.12*a, i===7 ? .23 : 0, 0])),
  ];
  for (const s of [-1, 1]) {
    const side = s > 0 ? 'L' : 'R';
    const fixed = (bone, pose) => qTrack(bone+side, [0, 2.8], [pose, pose]);
    treatment.push(
      fixed('Thigh', [-.99, 0, s*.19]),
      fixed('Shin', [2.48, 0, 0]),
      fixed('Foot', [.3, 0, 0]),
      qTrack('UpperArm'+side, t, pulse.map(a => [-1.45-.09*a,0,-s*.17])),
      qTrack('ForeArm'+side, t, pulse.map(a => [-.37+.18*a,0,-s*.255]))
    );
  }
  clips.treat = new THREE.AnimationClip('treat', 2.8, treatment);

  gesture('greet', [0, .42, .65, .88, 1.1, 1.34, 1.6, 2.12], {
    Chest: [rest, [0,.13,.04], [0,.17,.06], [0,.14,.04], [0,.16,.06], [0,.14,.04], [0,.1,.02], rest],
    Head: [rest, [-.08,-.1,-.08], [.11,-.13,-.04], [-.03,-.12,0], rest, [.04,-.11,0], rest, rest],
    UpperArmR: [right, [-2.22,0,-.73], [-2.48,0,-.8], [-2.4,0,-.76], [-2.48,0,-.8], [-2.4,0,-.76], [-2.12,0,-.7], right],
    ForeArmR: [elbow, [-.85,0,.54], [-.78,0,.09], [-.78,0,1.18], [-.78,0,.09], [-.78,0,1.18], [-.9,0,.58], elbow],
    HandR: [rest, rest, [0,0,-.24], [0,0,.24], [0,0,-.24], [0,0,.24], rest, rest],
  });

  gesture('checkWatch', [0, .38, .68, 1.28, 1.85, 2.4], {
    Chest: [rest, [.05,.06,0], [.12,.12,0], [.14,.1,.02], [.08,.06,0], rest],
    Head: [rest, [.18,0,0], [.52,.06,-.1], [.55,.04,-.1], [.16,0,0], rest],
    UpperArmL: [left, [-.5,0,.24], [-.97,0,.1], [-.99,0,.12], [-.89,0,.1], left],
    ForeArmL: [elbow, [-.7,0,-.5], [-1.27,0,-1.1], [-1.34,0,-1.04], [-1.19,0,-1], elbow],
    UpperArmR: [right, [.08,0,-.08], [.13,0,-.16], [.12,0,-.14], [.06,0,-.1], right],
  });

  gesture('lookBothWays', [0, .5, 1.12, 1.86, 2.55, 3.1, 4.2], {
    Chest: [rest, [.03,.32,0], [.05,.3,0], [.04,-.33,0], [.05,-.3,0], [.03,0,0], rest],
    Neck: [rest, [0,.26,0], [0,.24,0], [0,-.27,0], [0,-.24,0], rest, rest],
    Head: [rest, [0,.73,.04], [.05,.63,0], [0,-.74,-.04], [.04,-.67,0], [0,.1,0], rest],
    UpperArmL: [left, [.19,0,.12], [.13,0,.11], [-.22,0,.09], [-.14,0,.1], left, left],
    UpperArmR: [right, [-.22,0,-.1], [-.16,0,-.11], [.18,0,-.12], [.11,0,-.11], right, right],
  });

  const stretch = {
    Chest: [rest, [-.04,0,0], [-.09,0,0], [-.06,.05,.18], [-.08,-.04,-.17], [-.02,0,0], rest],
    Head: [rest, [-.12,0,0], [-.2,0,0], [-.1,0,-.08], [-.1,0,.08], [.08,0,0], rest],
  };
  for (const s of [-1, 1]) {
    const side = s > 0 ? 'L' : 'R';
    stretch['UpperArm' + side] = [.09,1.45,2.92,2.95,2.95,1.53,.09].map(z => [-.11,0,z*s]);
    stretch['ForeArm' + side] = [0,.12,.68,.72,.72,.16,0].map(z => [-.16,0,z*s]);
  }
  gesture('stretch', [0, .53, 1, 1.68, 2.61, 3.22, 3.8], stretch);

  gesture('wipeBrow', [0, .48, .92, 1.4, 1.84, 2.37], {
    Chest: [rest, [.07,.09,0], [.1,.14,0], [.1,-.04,0], [.06,-.1,0], rest],
    Head: [rest, [.08,0,0], [.18,0,.09], [.14,0,-.07], [.03,0,0], rest],
    UpperArmR: [right, [-1.54,0,-.47], [-2.37,0,-.1], [-2.38,0,-.47], [-1.72,0,-.55], right],
    ForeArmR: [elbow, [-1.12,0,.62], [-1.36,0,1.36], [-1.29,0,1.25], [-1.09,0,.65], elbow],
  });
  clips.stroll = buildWalkCycle('stroll', 1.08, .37, .47, .24, .01, .016);
  clips.jog = buildWalkCycle('jog', .71, .63, 1.12, .52, .09, .055, .925);
  return clips;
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

  const walkStart = new THREE.AnimationClip('walkStart', 0.32, [
    pTrack('Hips', [0, 0.14, 0.32], [[0, 0.94, 0], [0, 0.90, 0.04], [0, 0.94, 0.06]]),
    qTrack('Spine', [0, 0.16, 0.32], [[0.02, 0, 0], [0.16, 0.06, 0], [0.1, 0.03, 0]]),
    qTrack('ThighL', [0, 0.16, 0.32], [[0, 0, 0], [-0.52, 0, 0], [-0.32, 0, 0]]),
    qTrack('ShinL', [0, 0.16, 0.32], [[0.08, 0, 0], [0.46, 0, 0], [0.18, 0, 0]]),
    qTrack('ThighR', [0, 0.16, 0.32], [[0, 0, 0], [0.24, 0, 0], [0.34, 0, 0]]),
    qTrack('UpperArmR', [0, 0.16, 0.32], [[0, 0, -0.07], [-0.38, 0, -0.07], [-0.25, 0, -0.07]]),
  ]);

  const turnSharp = new THREE.AnimationClip('turnSharp', 0.34, [
    pTrack('Hips', [0, 0.17, 0.34], [[0, 0.94, 0], [0, 0.86, 0], [0, 0.93, 0]]),
    qTrack('Hips', [0, 0.17, 0.34], [[0.1, 0, 0], [0.18, 0.34, -0.14], [0.08, 0.06, 0]]),
    qTrack('Spine', [0, 0.17, 0.34], [[0.08, 0, 0], [0.2, 0.24, -0.12], [0.06, 0, 0]]),
    qTrack('ThighL', [0, 0.17, 0.34], [[-0.25, 0, 0], [-0.52, 0.22, 0.12], [-0.15, 0, 0]]),
    qTrack('ShinL', [0, 0.17, 0.34], [[0.2, 0, 0], [0.72, 0, 0], [0.18, 0, 0]]),
    qTrack('UpperArmL', [0, 0.17, 0.34], [[0, 0, 0.12], [-0.35, 0, 0.42], [0, 0, 0.1]]),
    qTrack('UpperArmR', [0, 0.17, 0.34], [[0, 0, -0.12], [0.25, 0, -0.4], [0, 0, -0.1]]),
  ]);

  const sprintStop = new THREE.AnimationClip('sprintStop', 0.38, [
    pTrack('Hips', [0, 0.16, 0.38], [[0, 0.92, 0], [0, 0.81, -0.04], [0, 0.94, 0]]),
    qTrack('Spine', [0, 0.16, 0.38], [[0.22, 0, 0], [-0.16, -0.12, 0], [0.04, 0, 0]]),
    qTrack('ThighL', [0, 0.16, 0.38], [[-0.45, 0, 0], [-0.72, 0, 0.08], [-0.08, 0, 0]]),
    qTrack('ShinL', [0, 0.16, 0.38], [[0.25, 0, 0], [0.58, 0, 0], [0.12, 0, 0]]),
    qTrack('ThighR', [0, 0.16, 0.38], [[0.32, 0, 0], [0.42, 0, -0.08], [0.06, 0, 0]]),
    qTrack('ShinR', [0, 0.16, 0.38], [[0.3, 0, 0], [0.78, 0, 0], [0.1, 0, 0]]),
    qTrack('UpperArmL', [0, 0.16, 0.38], [[-0.4, 0, 0.1], [-0.75, 0, 0.36], [0, 0, 0.08]]),
    qTrack('UpperArmR', [0, 0.16, 0.38], [[0.35, 0, -0.1], [-0.55, 0, -0.34], [0, 0, -0.08]]),
  ]);

  const climbCurb = new THREE.AnimationClip('climbCurb', 0.3, [
    pTrack('Hips', [0, 0.14, 0.3], [[0, 0.92, 0], [0, 0.98, 0.04], [0, 0.94, 0]]),
    qTrack('Spine', [0, 0.14, 0.3], [[0.08, 0, 0], [0.22, 0, 0], [0.08, 0, 0]]),
    qTrack('ThighL', [0, 0.14, 0.3], [[-0.1, 0, 0], [-0.96, 0, 0.06], [-0.2, 0, 0]]),
    qTrack('ShinL', [0, 0.14, 0.3], [[0.1, 0, 0], [1.05, 0, 0], [0.22, 0, 0]]),
    qTrack('ThighR', [0, 0.14, 0.3], [[0.12, 0, 0], [0.28, 0, 0], [-0.12, 0, 0]]),
  ]);

  const stumble = new THREE.AnimationClip('stumble', 0.48, [
    pTrack('Hips', [0, 0.16, 0.34, 0.48], [[0, 0.94, 0], [0, 0.76, -0.08], [0, 0.84, 0.04], [0, 0.94, 0]]),
    qTrack('Spine', [0, 0.16, 0.34, 0.48], [[0, 0, 0], [0.42, 0.18, 0.16], [0.18, -0.1, -0.08], [0.04, 0, 0]]),
    qTrack('UpperArmL', [0, 0.16, 0.34, 0.48], [[0, 0, 0.1], [-0.85, 0, 0.65], [-0.4, 0, 0.35], [0, 0, 0.08]]),
    qTrack('UpperArmR', [0, 0.16, 0.34, 0.48], [[0, 0, -0.1], [-0.65, 0, -0.72], [-0.35, 0, -0.35], [0, 0, -0.08]]),
    qTrack('ThighL', [0, 0.18, 0.48], [[0, 0, 0], [-0.68, 0, 0.16], [0, 0, 0]]),
    qTrack('ShinL', [0, 0.18, 0.48], [[0.1, 0, 0], [0.85, 0, 0], [0.1, 0, 0]]),
  ]);

  _clips = {
    ...streetClips(),
    dive:diveCycle(), swim:swimCycle(true), tread:swimCycle(false),
    dance:danceClip('dance',1), wave:danceClip('wave',-1),
    idle, walk, run, sprint, crouchIdle, crouchWalk,
    walkStart, turnSharp, sprintStop, climbCurb, stumble,
    jumpStart, jumpAir, jumpLand, reload,
    melee1, melee2, meleeSwing, hit, death, drive, ride, enterVeh,
  };
  return _clips;
}
