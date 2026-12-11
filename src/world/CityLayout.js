import { makeRng, clamp } from '../utils/math.js';

// ---------------------------------------------------------------------------
// World constants. Coordinates: x east, z south, y up. Heading yaw=0 faces +z.
// ---------------------------------------------------------------------------
export const ROAD_W = 14;
export const HWY_W = 22;
export const SIDEWALK = 4;
export const CURB_H = 0.14;
export const PITCH = 70;
export const NB = 6; // blocks per axis => 7 road lines per axis
export const EXTENT = 210;
export const WORLD_HALF = 300;
export const SHORE_Z = 268; // water starts here
export const RING_INSET = 2.6;
export const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // +x, +z, -x, -z

export const lineC = (i) => -EXTENT + i * PITCH;
export const roadWX = (i) => (i === NB ? HWY_W : ROAD_W); // width of the N-S road on x-line i
export const roadWZ = () => ROAD_W; // width of every E-W road
export const rightOf = (d) => [-DIRS[d][1], DIRS[d][0]];

const BLOCK_MAP = [
  ['res', 'res', 'com', 'com', 'res', 'parking'],
  ['garage', 'res', 'com', 'police', 'com', 'res'],
  ['res', 'com', 'park', 'res', 'gas', 'res'],
  ['res', 'hospital', 'clothes', 'com', 'res', 'res'],
  ['res', 'com', 'ammo', 'res', 'com', 'res'],
  ['res', 'com', 'res', 'com', 'res', 'res'],
];

export const DISTRICT_META = {
  downtown: { id: 'downtown', name: 'Midtown', color: '#8492a6' },
  residential: { id: 'residential', name: 'Oakwood', color: '#789e68' },
  industrial: { id: 'industrial', name: 'Eastside Industrial', color: '#8f8474' },
  harbor: { id: 'harbor', name: 'Bayside Harbor', color: '#70a4b8' },
  highway: { id: 'highway', name: 'Eastway Express', color: '#6e7682' },
};

// Distinct district architectural palettes
const PALETTE = {
  residential: {
    walls: [0xe6d6bc, 0xd8a88e, 0xc7d4be, 0xbbc9d6, 0xe0c49e, 0xd8cfc4, 0xdfb49b],
    roofs: [0x7d4335, 0x565b68, 0x674936, 0x4b5848],
    awnings: [0x9c3d32, 0x2f5e4e, 0x3b5375, 0xa87634],
  },
  downtown: {
    walls: [0xb4c0cd, 0x99adc2, 0xcbd1d8, 0xc2b5a4, 0x8da3b8, 0xa4b3ba, 0xd0d6de],
    roofs: [0x4c535e, 0x5f656e, 0x41464f],
    awnings: [0x223850, 0x7d2932, 0x1e5c4a, 0xb87a24, 0x3a3d45],
  },
  industrial: {
    walls: [0x9b968d, 0x8c857d, 0xa89282, 0x7f8890, 0xb0a798, 0x8b7265],
    roofs: [0x4a4d52, 0x5c534c, 0x3f444a],
    awnings: [0x8c4223, 0x45525c, 0x8f6b24],
  },
  harbor: {
    walls: [0xe6decb, 0xd4e2e6, 0xe8cab2, 0xc6d9d2, 0xdfd3be, 0xcbd5e0],
    roofs: [0x4f687a, 0x8f5542, 0x5c6e68, 0x4c5b6e],
    awnings: [0x1f6b8a, 0xc44b3b, 0x2c7a5f, 0xd99b26],
  },
};

function blockDistrict(bi, bj, type) {
  if (bj === 5) return 'harbor';
  if (type === 'garage' || type === 'parking' || type === 'gas') return 'industrial';
  if ((bi === 5 && bj <= 3) || (bi === 4 && bj === 0)) return 'industrial';
  if (type === 'com' || type === 'police' || type === 'hospital' || type === 'clothes' || type === 'ammo' || type === 'park') return 'downtown';
  return 'residential';
}

export class CityLayout {
  constructor() {
    const rng = makeRng(20240611);
    this.rng = rng;
    this.blocks = [];
    this.nodes = [];
    this.buildings = [];
    this.specials = {}; // landmark data keyed by type
    this.rings = [];
    this.trees = []; // {x,z,s,palm,collide,tint}
    this.bushes = []; // {x,z,s}
    this.lamps = []; // {x,z,dx,dz,highway}
    this.colliders = []; // {x,y,z,hx,hy,hz}
    this.benches = [];
    this.props = {
      hydrants: [],
      bins: [],
      benches: [],
      busStops: [],
      signs: [],
      barriers: [],
      fences: [],
      dumpsters: [],
      containers: [],
      billboards: [],
      manholes: [],
      powerLines: [], // pairs [ax, ay, az, bx, by, bz]
    };
    this._buildNodes();
    this._buildBlocks(rng);
    this._buildHighwayProps(rng);
    this._buildManholes(rng);
    this._buildRings();
  }

  // ---- nodes -------------------------------------------------------------
  _buildNodes() {
    for (let j = 0; j <= NB; j++) {
      for (let i = 0; i <= NB; i++) {
        this.nodes.push({
          id: j * (NB + 1) + i, i, j, x: lineC(i), z: lineC(j),
          hx: roadWX(i) / 2, hz: ROAD_W / 2,
          off: (i * 7 + j * 13) % 40 * 1.0,
          highway: i === NB,
        });
      }
    }
  }
  node(i, j) {
    if (i < 0 || j < 0 || i > NB || j > NB) return null;
    return this.nodes[j * (NB + 1) + i];
  }
  neighbor(node, d) {
    return this.node(node.i + DIRS[d][0], node.j + DIRS[d][1]);
  }
  nearestNode(x, z) {
    const i = clamp(Math.round((x + EXTENT) / PITCH), 0, NB);
    const j = clamp(Math.round((z + EXTENT) / PITCH), 0, NB);
    return this.node(i, j);
  }
  halfLen(node, d) {
    return d % 2 === 0 ? node.hx : node.hz;
  }
  laneOff(node, d) {
    if (d % 2 === 0) return 3.5;
    return node.i === NB ? 5.5 : 3.5;
  }
  entryPoint(node, d) {
    const [dx, dz] = DIRS[d];
    const [rx, rz] = rightOf(d);
    const h = this.halfLen(node, d);
    const o = this.laneOff(node, d);
    return { x: node.x - dx * h + rx * o, z: node.z - dz * h + rz * o };
  }
  exitPoint(node, d) {
    const [dx, dz] = DIRS[d];
    const [rx, rz] = rightOf(d);
    const h = this.halfLen(node, d);
    const o = this.laneOff(node, d);
    return { x: node.x + dx * h + rx * o, z: node.z + dz * h + rz * o };
  }
  turnPath(node, din, dout, samples = 5) {
    const a = this.entryPoint(node, din);
    const b = this.exitPoint(node, dout);
    const out = [];
    if (din === dout) { out.push(a, b); return out; }
    const [rxi, rzi] = rightOf(din);
    const [rxo, rzo] = rightOf(dout);
    const oi = this.laneOff(node, din), oo = this.laneOff(node, dout);
    const cx = din % 2 === 0 ? node.x + rxo * oo : node.x + rxi * oi;
    const cz = din % 2 === 0 ? node.z + rzi * oi : node.z + rzo * oo;
    for (let k = 0; k <= samples; k++) {
      const t = k / samples, u = 1 - t;
      out.push({
        x: u * u * a.x + 2 * u * t * cx + t * t * b.x,
        z: u * u * a.z + 2 * u * t * cz + t * t * b.z,
      });
    }
    return out;
  }
  lightState(node, axis, t) {
    let p = (t + node.off) % 40;
    if (axis === 1) p = (p + 20) % 40;
    if (p < 16) return 0;
    if (p < 19) return 1;
    return 2;
  }
  redRemaining(node, axis, t) {
    let p = (t + node.off) % 40;
    if (axis === 1) p = (p + 20) % 40;
    return p >= 19 ? 40 - p : 0;
  }
  timeToGreen(node, axis, t) {
    let p = (t + node.off) % 40;
    if (axis === 1) p = (p + 20) % 40;
    return p < 16 ? 0 : 40 - p;
  }

  // ---- blocks ------------------------------------------------------------
  _buildBlocks(rng) {
    for (let bj = 0; bj < NB; bj++) {
      for (let bi = 0; bi < NB; bi++) {
        const x0 = lineC(bi) + roadWX(bi) / 2;
        const x1 = lineC(bi + 1) - roadWX(bi + 1) / 2;
        const z0 = lineC(bj) + ROAD_W / 2;
        const z1 = lineC(bj + 1) - ROAD_W / 2;
        const type = BLOCK_MAP[bj][bi];
        const district = blockDistrict(bi, bj, type);
        const b = {
          id: bj * NB + bi, bi, bj, type, district, x0, x1, z0, z1,
          cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0,
          lot: { x0: x0 + SIDEWALK, x1: x1 - SIDEWALK, z0: z0 + SIDEWALK, z1: z1 - SIDEWALK },
          buildings: [],
        };
        this.blocks.push(b);
      }
    }
    for (const b of this.blocks) {
      if (b.type === 'res') {
        if (b.district === 'industrial') this._genInd(b, rng);
        else this._genRes(b, rng);
      } else if (b.type === 'com') {
        this._genCom(b, rng);
      } else {
        this._genSpecial(b, rng);
      }
      this._genStreetProps(b, rng);
    }
    this._genBeach(rng);
  }

  block(bi, bj) {
    if (bi < 0 || bj < 0 || bi >= NB || bj >= NB) return null;
    return this.blocks[bj * NB + bi];
  }
  blockAt(x, z) {
    const bi = Math.floor((x + EXTENT) / PITCH), bj = Math.floor((z + EXTENT) / PITCH);
    const b = this.block(bi, bj);
    if (b && x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return b;
    return null;
  }

  districtAt(x, z) {
    if (x >= lineC(NB) - HWY_W / 2 - 4 && z < 217) return DISTRICT_META.highway;
    if (z >= 214) return DISTRICT_META.harbor;
    const b = this.blockAt(x, z);
    if (b) return DISTRICT_META[b.district] || DISTRICT_META.downtown;
    const bi = clamp(Math.floor((x + EXTENT) / PITCH), 0, NB - 1);
    const bj = clamp(Math.floor((z + EXTENT) / PITCH), 0, NB - 1);
    const near = this.block(bi, bj);
    return DISTRICT_META[near?.district || 'downtown'];
  }

  _addBuilding(b, o) {
    const pal = PALETTE[b.district] || PALETTE.downtown;
    const rec = {
      y0: 0, collide: true, gable: false, alongX: true,
      uo: this.rng() * 16,
      district: b.district,
      awningColor: this.rng.pick(pal.awnings),
      signIdx: this.rng.int(0, 11),
      balconies: false,
      waterTower: false,
      storefront: false,
      ...o,
      block: b.id,
    };
    b.buildings.push(rec);
    this.buildings.push(rec);
    return rec;
  }

  _genRes(b, rng) {
    const L = b.lot;
    const pal = PALETTE[b.district] || PALETTE.residential;
    const cw = (L.x1 - L.x0) / 2, cd = (L.z1 - L.z0) / 2;
    for (let cj = 0; cj < 2; cj++) {
      for (let ci = 0; ci < 2; ci++) {
        const ccx = L.x0 + cw * (ci + 0.5), ccz = L.z0 + cd * (cj + 0.5);
        if (b.district === 'harbor' || rng.chance(0.28)) {
          const floors = b.district === 'harbor' ? rng.int(3, 5) : rng.int(4, 6);
          const w = rng.range(15, Math.min(19, cw - 3)), d = rng.range(14, Math.min(18, cd - 3));
          this._addBuilding(b, {
            kind: 'apt', x: ccx + rng.range(-1.3, 1.3), z: ccz + rng.range(-1.3, 1.3),
            w, d, h: floors * 3.2,
            color: rng.pick(pal.walls), roof: rng.pick(pal.roofs),
            balconies: true, storefront: b.district === 'harbor' || rng.chance(0.45),
            waterTower: rng.chance(0.25),
          });
        } else {
          const floors = rng.chance(0.48) ? 2 : 1;
          const w = rng.range(11, 15), d = rng.range(10, 13);
          const hx = ccx + rng.range(-1.8, 1.8), hz = ccz + rng.range(-1.8, 1.8);
          this._addBuilding(b, {
            kind: 'house', x: hx, z: hz, w, d, h: floors * 3.2,
            color: rng.pick(pal.walls), roof: rng.pick(pal.roofs),
            gable: true, alongX: rng.chance(0.5), roofH: 2.5,
          });
          // Small yard bushes near house corners
          this.bushes.push({ x: hx - w / 2 - 1.1, z: hz + d / 2 - 1.0, s: rng.range(0.75, 1.15) });
          if (rng.chance(0.6)) this.bushes.push({ x: hx + w / 2 + 1.1, z: hz - d / 2 + 1.0, s: rng.range(0.7, 1.1) });
        }
      }
    }
    // Low residential yard hedges / picket fences along outer lot border
    if (b.district === 'residential') {
      this.props.fences.push({ x: b.cx, z: L.z0 + 0.4, len: L.x1 - L.x0 - 8, yaw: 0, kind: 'wood' });
    }
  }

  _genInd(b, rng) {
    const L = b.lot;
    const pal = PALETTE.industrial;
    const lw = L.x1 - L.x0, ld = L.z1 - L.z0;
    const cx = (L.x0 + L.x1) / 2, cz = (L.z0 + L.z1) / 2;
    // Two industrial warehouses or factory + yard with shipping containers
    const w1 = lw * 0.56, d1 = ld * 0.72;
    this._addBuilding(b, {
      kind: 'warehouse', x: L.x0 + w1 / 2 + 2, z: cz - 2, w: w1, d: d1, h: rng.int(2, 3) * 3.2,
      color: rng.pick(pal.walls), roof: rng.pick(pal.roofs), waterTower: rng.chance(0.5),
    });
    const w2 = lw * 0.30, d2 = ld * 0.44;
    this._addBuilding(b, {
      kind: 'warehouse', x: L.x1 - w2 / 2 - 2, z: L.z0 + d2 / 2 + 3, w: w2, d: d2, h: rng.int(2, 4) * 3.2,
      color: rng.pick(pal.walls), roof: rng.pick(pal.roofs),
    });
    // Shipping containers in industrial yard
    const cols = [0x9e362b, 0x2a547a, 0x356946, 0xb87e28];
    const cy = L.z1 - 8;
    for (let k = 0; k < 2; k++) {
      const kx = L.x1 - 7 - k * 4.2;
      this.props.containers.push({ x: kx, y: CURB_H, z: cy, yaw: 0, color: rng.pick(cols) });
      this.colliders.push({ x: kx, y: 1.4, z: cy, hx: 1.3, hy: 1.4, hz: 3.1 });
    }
    this.props.dumpsters.push({ x: L.x0 + 4, z: L.z1 - 4, yaw: 0 });
    this.props.fences.push({ x: L.x1 - 1, z: L.z1 - 8, len: 14, yaw: Math.PI / 2, kind: 'chain' });
  }

  _genCom(b, rng) {
    const L = b.lot;
    const pal = PALETTE[b.district] || PALETTE.downtown;
    const lw = L.x1 - L.x0, ld = L.z1 - L.z0;
    const cx = (L.x0 + L.x1) / 2, cz = (L.z0 + L.z1) / 2;
    if (b.district === 'downtown' && rng.chance(0.55)) {
      this._addBuilding(b, {
        kind: 'podium', x: cx, z: cz, w: lw - 4, d: ld - 4, h: 6.4,
        color: rng.pick(pal.walls), roof: 0x50555e, storefront: true,
      });
      const floors = rng.int(7, 16);
      const w = rng.range(20, 29), d = rng.range(20, 29);
      this._addBuilding(b, {
        kind: 'tower', x: cx + rng.range(-2.5, 2.5), z: cz + rng.range(-2.5, 2.5), w, d, h: floors * 3.2, y0: 6.4,
        color: rng.pick(pal.walls), roof: 0x454a54, collide: false,
      });
      if (rng.chance(0.55)) {
        this.props.billboards.push({ x: cx, y: 6.4, z: cz + (ld - 4) / 2 - 0.8, yaw: 0, signIdx: rng.pick([4, 8, 9, 10]) });
      }
    } else {
      const alongX = rng.chance(0.5);
      for (let k = 0; k < 2; k++) {
        const floors = b.district === 'harbor' ? rng.int(3, 6) : rng.int(3, 8);
        if (alongX) {
          const w = lw / 2 - 4;
          this._addBuilding(b, {
            kind: 'mid', x: L.x0 + lw * (k + 0.5) / 2, z: cz + rng.range(-1.8, 1.8),
            w, d: ld * rng.range(0.58, 0.8), h: floors * 3.2,
            color: rng.pick(pal.walls), roof: rng.pick(pal.roofs),
            storefront: true, balconies: b.district === 'harbor' || rng.chance(0.35),
            waterTower: rng.chance(0.2),
          });
        } else {
          const d = ld / 2 - 4;
          this._addBuilding(b, {
            kind: 'mid', x: cx + rng.range(-1.8, 1.8), z: L.z0 + ld * (k + 0.5) / 2,
            w: lw * rng.range(0.58, 0.8), d, h: floors * 3.2,
            color: rng.pick(pal.walls), roof: rng.pick(pal.roofs),
            storefront: true, balconies: b.district === 'harbor' || rng.chance(0.35),
            waterTower: rng.chance(0.2),
          });
        }
      }
    }
  }

  _genSpecial(b, rng) {
    const L = b.lot;
    const lcx = (L.x0 + L.x1) / 2, lcz = (L.z0 + L.z1) / 2;
    const S = this.specials;
    switch (b.type) {
      case 'garage': {
        const bld = this._addBuilding(b, { kind: 'garage', x: lcx - 6, z: L.z0 + 11, w: 30, d: 16, h: 7.5, color: 0x9aa4ae, roof: 0x4b5058 });
        const slots = [];
        for (let r = 0; r < 2; r++) for (let k = 0; k < 5; k++) slots.push({ x: lcx - 18 + k * 9, z: L.z0 + 30 + r * 9, yaw: Math.PI });
        S.garage = { block: b, building: bld, marker: { x: lcx - 6, z: L.z0 + 22 }, slots, lot: L };
        this.props.dumpsters.push({ x: L.x1 - 3.5, z: L.z0 + 10, yaw: Math.PI / 2 });
        break;
      }
      case 'police': {
        const bld = this._addBuilding(b, { kind: 'police', x: lcx, z: L.z0 + 12, w: 34, d: 20, h: 11, color: 0xa9b6c8, roof: 0x3a4660 });
        const slots = [];
        for (let k = 0; k < 4; k++) slots.push({ x: lcx - 15 + k * 10, z: L.z0 + 37, yaw: Math.PI });
        S.police = { block: b, building: bld, marker: { x: lcx, z: L.z0 + 25.5 }, slots, lot: L };
        break;
      }
      case 'hospital': {
        const bld = this._addBuilding(b, { kind: 'hospital', x: lcx - 4, z: L.z0 + 14, w: 36, d: 24, h: 19.2, color: 0xeef2f4, roof: 0x8d98a3 });
        const wing = this._addBuilding(b, { kind: 'hospital', x: lcx + 17, z: L.z0 + 36, w: 14, d: 14, h: 9.6, color: 0xe2e8ec, roof: 0x8d98a3 });
        S.hospital = { block: b, building: bld, wing, marker: { x: lcx - 4, z: L.z0 + 29.5 }, lot: L };
        break;
      }
      case 'gas': {
        const shop = this._addBuilding(b, { kind: 'gasshop', x: lcx + 6, z: L.z0 + 8, w: 18, d: 9, h: 4.5, color: 0xe9e3d3, roof: 0xb23b3b });
        S.gas = { block: b, shop, canopy: { x: lcx - 3, z: lcz + 5, w: 20, d: 12, h: 5.6 }, marker: { x: lcx + 6, z: L.z0 + 14.6 }, lot: L };
        break;
      }
      case 'clothes': {
        const bld = this._addBuilding(b, { kind: 'clothes', x: lcx, z: L.z0 + 10, w: 26, d: 14, h: 6.4, color: 0xe7c6d8, roof: 0x7a4a62 });
        S.clothes = { block: b, building: bld, marker: { x: lcx, z: L.z0 + 19.5 }, lot: L };
        break;
      }
      case 'ammo': {
        const bld = this._addBuilding(b, { kind: 'ammo', x: lcx, z: L.z0 + 10, w: 24, d: 14, h: 6.4, color: 0xb7b09a, roof: 0x4a4a3e });
        S.ammo = { block: b, building: bld, marker: { x: lcx, z: L.z0 + 19.5 }, lot: L };
        break;
      }
      case 'parking': {
        const slots = [];
        for (let r = 0; r < 3; r++) for (let k = 0; k < 7; k++) slots.push({ x: L.x0 + 5 + k * 6, z: L.z0 + 8 + r * 15, yaw: r % 2 ? 0 : Math.PI });
        S.parking = { block: b, slots, lot: L };
        this.props.barriers.push({ x: L.x0 + 2, z: L.z0 + 2, yaw: 0 }, { x: L.x1 - 2, z: L.z0 + 2, yaw: 0 });
        break;
      }
      case 'park': {
        S.park = { block: b, cx: b.cx, cz: b.cz, lot: L };
        for (let k = 0; k < 26; k++) {
          const x = rng.range(L.x0 + 2, L.x1 - 2), z = rng.range(L.z0 + 2, L.z1 - 2);
          if (Math.abs(x - b.cx) < 5 || Math.abs(z - b.cz) < 5) continue;
          if (Math.hypot(x - (b.cx + 13), z - (b.cz - 11)) < 9) continue;
          this.trees.push({ x, z, s: rng.range(0.95, 1.45), palm: false, collide: true, tint: rng() });
        }
        for (let k = 0; k < 18; k++) {
          const x = rng.range(L.x0 + 1.8, L.x1 - 1.8), z = rng.range(L.z0 + 1.8, L.z1 - 1.8);
          if (Math.abs(x - b.cx) < 4.5 || Math.abs(z - b.cz) < 4.5) continue;
          if (Math.hypot(x - (b.cx + 13), z - (b.cz - 11)) < 8.8) continue;
          this.bushes.push({ x, z, s: rng.range(0.8, 1.35) });
        }
        this.colliders.push({ x: b.cx, y: 0.5, z: b.cz, hx: 3.6, hy: 0.5, hz: 3.6 });
        for (const [bx, bz, w, d] of [[b.cx + 6, b.cz + 3, 0.6, 2], [b.cx - 6, b.cz + 3, 0.6, 2], [b.cx + 3, b.cz - 7, 2, 0.6], [b.cx - 3, b.cz + 8, 2, 0.6]]) {
          this.benches.push({ x: bx, z: bz, w, d });
        }
        break;
      }
      default:
    }
  }

  _genStreetProps(b, rng) {
    const inset = 0.85;
    const edges = [
      { ax: 'x', c: b.z0 + inset, from: b.x0 + 6, to: b.x1 - 6, yaw: 0, dir: [0, -1], inDir: [0, 1] },
      { ax: 'x', c: b.z1 - inset, from: b.x0 + 6, to: b.x1 - 6, yaw: Math.PI, dir: [0, 1], inDir: [0, -1] },
      { ax: 'z', c: b.x0 + inset, from: b.z0 + 6, to: b.z1 - 6, yaw: Math.PI / 2, dir: [-1, 0], inDir: [1, 0] },
      { ax: 'z', c: b.x1 - inset, from: b.z0 + 6, to: b.z1 - 6, yaw: -Math.PI / 2, dir: [1, 0], inDir: [-1, 0] },
    ];
    for (let ei = 0; ei < edges.length; ei++) {
      const e = edges[ei];
      const len = e.to - e.from;
      const nLamp = Math.max(2, Math.round(len / 26));
      const edgeLamps = [];
      for (let k = 0; k < nLamp; k++) {
        const t = e.from + (len * (k + 0.5)) / nLamp;
        const pos = e.ax === 'x' ? { x: t, z: e.c } : { x: e.c, z: t };
        this.lamps.push({ ...pos, dx: e.dir[0], dz: e.dir[1], highway: false });
        edgeLamps.push(pos);
        this.colliders.push({ x: pos.x, y: 2, z: pos.z, hx: 0.16, hy: 2, hz: 0.16 });
      }
      // Power lines along residential & industrial outer corridors
      if ((b.district === 'residential' || b.district === 'industrial') && ei === 0 && edgeLamps.length >= 2) {
        for (let k = 0; k < edgeLamps.length - 1; k++) {
          const a = edgeLamps[k], c2 = edgeLamps[k + 1];
          this.props.powerLines.push([a.x, 6.9, a.z, c2.x, 6.9, c2.z]);
        }
      }
      // Trees along sidewalks
      if (b.type === 'park' || (b.district !== 'industrial' && rng.chance(0.65))) {
        const nTree = Math.max(2, Math.round(len / 14));
        for (let k = 0; k < nTree; k++) {
          const t = e.from + (len * (k + 0.25)) / nTree;
          if (rng.chance(0.22)) continue;
          const pos = e.ax === 'x'
            ? { x: t, z: e.c + e.inDir[1] * 0.9 }
            : { x: e.c + e.inDir[0] * 0.9, z: t };
          if (this.lamps.some((l) => Math.hypot(l.x - pos.x, l.z - pos.z) < 3.2)) continue;
          this.trees.push({ ...pos, s: rng.range(0.85, 1.25), palm: b.district === 'harbor' && ei === 1, collide: true, tint: rng() });
        }
      }
      // Curb-side street furniture (clear of ped ring at inset=2.6m)
      const ptAt = (t, shift = 0.0) => (e.ax === 'x'
        ? { x: t, z: e.c + e.inDir[1] * shift }
        : { x: e.c + e.inDir[0] * shift, z: t });
      const clearOfLamps = (p, minD = 2.4) => !this.lamps.some((l) => Math.hypot(l.x - p.x, l.z - p.z) < minD)
        && !this.trees.some((tr) => Math.hypot(tr.x - p.x, tr.z - p.z) < minD);

      // Fire hydrant near one corner per block
      if (ei === 0 && rng.chance(0.75)) {
        const hp = ptAt(e.from + 2.2, 0.1);
        if (clearOfLamps(hp, 2.0)) this.props.hydrants.push({ x: hp.x, z: hp.z, yaw: e.yaw });
      }
      // Trash bins along busy sidewalks
      if (rng.chance(0.55)) {
        const bp = ptAt(e.from + len * 0.32, 0.2);
        if (clearOfLamps(bp, 2.2)) this.props.bins.push({ x: bp.x, z: bp.z, yaw: e.yaw });
      }
      // Sidewalk benches (downtown / harbor / park)
      if ((b.district === 'downtown' || b.district === 'harbor' || b.type === 'park') && ei === 1 && rng.chance(0.5)) {
        const bp = ptAt(e.from + len * 0.65, 2.7);
        if (clearOfLamps(bp, 2.5)) this.props.benches.push({ x: bp.x, z: bp.z, yaw: e.yaw + Math.PI });
      }
      // Bus stops on major downtown / harbor avenue fronts
      if ((b.district === 'downtown' || b.district === 'harbor') && ei === 0 && (b.bi === 1 || b.bi === 3) && b.type !== 'park' && rng.chance(0.55)) {
        const sp = ptAt(e.from + len * 0.5, 2.4);
        if (clearOfLamps(sp, 2.8)) {
          this.props.busStops.push({ x: sp.x, z: sp.z, yaw: e.yaw });
          this.colliders.push({ x: sp.x, y: 1.3, z: sp.z, hx: e.ax === 'x' ? 1.8 : 0.6, hy: 1.3, hz: e.ax === 'x' ? 0.6 : 1.8 });
        }
      }
      // Street / speed-limit signs near corners
      if (ei === 2 && rng.chance(0.5)) {
        const sp = ptAt(e.to - 1.2, 0.15);
        if (clearOfLamps(sp, 2.0)) this.props.signs.push({ x: sp.x, z: sp.z, yaw: e.yaw });
      }
    }
  }

  _buildHighwayProps(rng) {
    const hx = lineC(NB);
    const half = HWY_W / 2;
    // Double-arm tall highway cobra lamps along eastern outer shoulder & north approach
    for (let z = -280; z <= 200; z += 36) {
      if (Math.abs((z + EXTENT) % PITCH) < 12) continue;
      this.lamps.push({ x: hx + half + 1.2, z, dx: -1, dz: 0, highway: true });
      this.colliders.push({ x: hx + half + 1.2, y: 3, z, hx: 0.22, hy: 3, hz: 0.22 });
      // Highway concrete Jersey barriers along the outer east edge
      this.props.barriers.push({ x: hx + half + 0.6, z: z + 10, yaw: Math.PI / 2 });
      this.props.barriers.push({ x: hx + half + 0.6, z: z - 10, yaw: Math.PI / 2 });
    }
    // Roadside highway billboards facing oncoming drivers
    for (const [z, si] of [[-240, 9], [-105, 8], [35, 10], [175, 11]]) {
      this.props.billboards.push({ x: hx + half + 5.5, y: 0, z, yaw: -Math.PI / 2, signIdx: si, tall: true });
    }
    void rng;
  }

  _buildManholes(rng) {
    for (const node of this.nodes) {
      if (rng.chance(0.6)) {
        this.props.manholes.push({ x: node.x + rng.range(-2.5, 2.5), z: node.z + rng.range(-2.5, 2.5) });
      }
      if (node.i < NB && rng.chance(0.5)) {
        this.props.manholes.push({ x: node.x + PITCH * 0.5 + rng.range(-8, 8), z: node.z + rng.range(-3, 3) });
      }
      if (node.j < NB && rng.chance(0.5)) {
        this.props.manholes.push({ x: node.x + rng.range(-3, 3), z: node.z + PITCH * 0.5 + rng.range(-8, 8) });
      }
    }
  }

  _genBeach(rng) {
    this.beach = {
      umbrellas: [],
      hut: { x: -90, z: 238, w: 5, d: 4 },
      pier: { x: 0, z0: 236, z1: 296, w: 6, y: 0.4 },
      marinaPier: { x: 118, z0: 236, z1: 288, w: 5.4, y: 0.4 },
      lighthouse: { x: 192, z: 274 },
      boats: [
        { x: -12, z: 282, yaw: 0.2, kind: 'cruiser', color: 0xf0f2f5, stripe: 0x1d4e89 },
        { x: 11, z: 289, yaw: -0.35, kind: 'skiff', color: 0xe6e0d4, stripe: 0xc0392b },
        { x: 109, z: 278, yaw: 0.1, kind: 'sailboat', color: 0xf4f6f8, stripe: 0x246b5c },
        { x: 127, z: 283, yaw: -0.15, kind: 'cruiser', color: 0xf0ece2, stripe: 0xd9822b },
        { x: 110, z: 292, yaw: 0.25, kind: 'skiff', color: 0xdce4ea, stripe: 0x2b4c7e },
        { x: -58, z: 298, yaw: 1.15, kind: 'sailboat', color: 0xffffff, stripe: 0x1f5b8f },
      ],
    };
    for (let x = -190; x <= 190; x += 38) {
      this.lamps.push({ x, z: 221, dx: 0, dz: -1, highway: false });
      this.colliders.push({ x, y: 2, z: 221, hx: 0.16, hy: 2, hz: 0.16 });
    }
    // Boardwalk benches facing the ocean
    for (let x = -165; x <= 165; x += 48) {
      if (Math.abs(x) < 12) continue;
      this.props.benches.push({ x, z: 222.8, yaw: 0 });
    }
    for (let k = 0; k < 24; k++) {
      const x = -200 + k * 17.5 + rng.range(-3.5, 3.5);
      if (Math.abs(x) < 10 || Math.abs(x - 118) < 9) continue;
      this.trees.push({ x, z: rng.range(226, 233), s: rng.range(0.95, 1.38), palm: true, collide: true, tint: rng() });
    }
    for (let k = 0; k < 14; k++) {
      const x = rng.range(-180, 175), z = rng.range(239, 258);
      if (Math.abs(x) < 8 || Math.abs(x + 90) < 8 || Math.abs(x - 118) < 9) continue;
      this.beach.umbrellas.push({ x, z, color: rng.pick([0xe74c3c, 0xf1c40f, 0x3498db, 0xecf0f1, 0xe67e22]) });
    }
    const h = this.beach.hut;
    this.colliders.push({ x: h.x, y: 1.5, z: h.z, hx: h.w / 2, hy: 1.5, hz: h.d / 2 });
  }

  // ---- ped rings -----------------------------------------------------------
  _buildRings() {
    for (const b of this.blocks) {
      const r = {
        id: b.id, block: b,
        x0: b.x0 + RING_INSET, x1: b.x1 - RING_INSET, z0: b.z0 + RING_INSET, z1: b.z1 - RING_INSET,
      };
      r.W = r.x1 - r.x0; r.H = r.z1 - r.z0; r.P = 2 * (r.W + r.H);
      this.rings.push(r);
    }
    const beach = { id: 100, block: null, x0: -195, x1: 195, z0: 225.5, z1: 250 };
    beach.W = beach.x1 - beach.x0; beach.H = beach.z1 - beach.z0; beach.P = 2 * (beach.W + beach.H);
    this.rings.push(beach);
    this.beachRing = beach;
  }
  ringPoint(r, s, out = {}) {
    s = ((s % r.P) + r.P) % r.P;
    if (s < r.W) { out.x = r.x0 + s; out.z = r.z0; out.dx = 1; out.dz = 0; return out; }
    s -= r.W;
    if (s < r.H) { out.x = r.x1; out.z = r.z0 + s; out.dx = 0; out.dz = 1; return out; }
    s -= r.H;
    if (s < r.W) { out.x = r.x1 - s; out.z = r.z1; out.dx = -1; out.dz = 0; return out; }
    s -= r.W;
    out.x = r.x0; out.z = r.z1 - s; out.dx = 0; out.dz = -1;
    return out;
  }
  ringCornerS(r, k) {
    return [0, r.W, r.W + r.H, 2 * r.W + r.H][k];
  }
  ringNearestS(r, x, z) {
    const cx = clamp(x, r.x0, r.x1), cz = clamp(z, r.z0, r.z1);
    const dl = cx - r.x0, dr = r.x1 - cx, dt = cz - r.z0, db = r.z1 - cz;
    const m = Math.min(dl, dr, dt, db);
    if (m === dt) return cx - r.x0;
    if (m === dr) return r.W + (cz - r.z0);
    if (m === db) return r.W + r.H + (r.x1 - cx);
    return 2 * r.W + r.H + (r.z1 - cz);
  }
  crossing(b, corner, dir) {
    let nb = null, tc = 0, node = null, axis = 0;
    const { bi, bj } = b;
    if (dir === 'E' || dir === 'W') {
      axis = 1;
      const top = corner === 0 || corner === 1;
      const nj = top ? bj : bj + 1;
      if (dir === 'E') { nb = this.block(bi + 1, bj); node = this.node(bi + 1, nj); tc = top ? 0 : 3; }
      else { nb = this.block(bi - 1, bj); node = this.node(bi, nj); tc = top ? 1 : 2; }
    } else {
      axis = 0;
      const left = corner === 0 || corner === 3;
      const ni = left ? bi : bi + 1;
      if (dir === 'N') { nb = this.block(bi, bj - 1); node = this.node(ni, bj); tc = left ? 3 : 2; }
      else { nb = this.block(bi, bj + 1); node = this.node(ni, bj + 1); tc = left ? 0 : 1; }
    }
    if (!nb) return null;
    return { target: this.rings[nb.id], corner: tc, node, axis };
  }
  static cornerDirs(corner) {
    return [['W', 'N'], ['E', 'N'], ['E', 'S'], ['W', 'S']][corner];
  }

  // ---- queries -------------------------------------------------------------
  inWater(x, z) {
    return z > SHORE_Z;
  }

  /** Ground material surface at (x,z) for footsteps, dust, splashes, and grip. */
  surfaceAt(x, z) {
    const p = this.beach?.pier;
    if (p && Math.abs(x - p.x) <= p.w / 2 && z >= p.z0 && z <= p.z1) return 'wood';
    const mp = this.beach?.marinaPier;
    if (mp && Math.abs(x - mp.x) <= mp.w / 2 && z >= mp.z0 && z <= mp.z1) return 'wood';
    if (z > SHORE_Z) return 'water';
    if (z >= 217 && z <= 224) return 'wood';
    if (z > 224) return 'sand';
    if (this.isGrass(x, z)) return 'grass';
    const b = this.blockAt(x, z);
    if (b) {
      const L = b.lot;
      const inLot = x >= L.x0 && x <= L.x1 && z >= L.z0 && z <= L.z1;
      if (inLot && (b.type === 'parking' || b.type === 'gas' || (b.type === 'garage' && z >= L.z0 + 19) || (b.type === 'police' && z >= L.z0 + 24))) {
        return 'asphalt';
      }
      return 'concrete';
    }
    return this.onRoad(x, z) ? 'asphalt' : 'grass';
  }

  /** Visual surface Y at (x,z): accounts for curbs, drive-in lots, boardwalk, and piers. */
  groundY(x, z) {
    const p = this.beach?.pier;
    if (p && Math.abs(x - p.x) <= p.w / 2 && z >= p.z0 && z <= p.z1) return p.y;
    const mp = this.beach?.marinaPier;
    if (mp && Math.abs(x - mp.x) <= mp.w / 2 && z >= mp.z0 && z <= mp.z1) return mp.y;
    if (z >= 217 && z <= 224) return 0.1;
    const b = this.blockAt(x, z);
    if (b) {
      const L = b.lot;
      const inLot = x >= L.x0 && x <= L.x1 && z >= L.z0 && z <= L.z1;
      if (inLot) {
        if (b.type === 'parking' || b.type === 'gas') return 0.085;
        if (b.type === 'garage' && z >= L.z0 + 19) return 0.085;
        if (b.type === 'police' && z >= L.z0 + 24) return 0.085;
        if (b.type === 'hospital' && z >= L.z0 + 28 && x <= L.x1 - 16) return 0.085;
      }
      return CURB_H;
    }
    if (this.onRoad(x, z)) return 0.04;
    if (z > 224 && z <= SHORE_Z + 8) return 0.02;
    return 0;
  }

  /** True when (x,z) sits on grass (park, residential lawns, outer greenbelt). */
  isGrass(x, z) {
    if (z >= 216) return false;
    if (Math.abs(x - lineC(NB)) < HWY_W / 2 + 2) return false;
    const b = this.blockAt(x, z);
    if (b) {
      const L = b.lot;
      if (x < L.x0 + 0.5 || x > L.x1 - 0.5 || z < L.z0 + 0.5 || z > L.z1 - 0.5) return false;
      if (b.type === 'park') {
        if (Math.abs(x - b.cx) < 2.6 || Math.abs(z - b.cz) < 2.6) return false;
        if (Math.hypot(x - (b.cx + 13), z - (b.cz - 11)) < 9.0) return false;
        return true;
      }
      if (b.type === 'res' && b.district === 'residential') {
        return !this.insideBuilding(x, z, 0.9);
      }
      return false;
    }
    if (this.onRoad(x, z)) return false;
    return Math.abs(x) < 290 && Math.abs(z) < 290;
  }

  insideBuilding(x, z, r = 0, out = null) {
    const b = this.blockAt(x, z);
    if (!b) return false;
    for (const bd of b.buildings) {
      if (!bd.collide) continue;
      if (Math.abs(x - bd.x) < bd.w / 2 + r && Math.abs(z - bd.z) < bd.d / 2 + r) {
        if (out) out.b = bd;
        return true;
      }
    }
    return false;
  }
  onRoad(x, z) {
    if (Math.abs(x - lineC(NB)) <= HWY_W / 2 && z >= -296 && z <= EXTENT + ROAD_W / 2) return true;
    return !this.blockAt(x, z) && Math.abs(x) < EXTENT + 12 && Math.abs(z) < EXTENT + 12;
  }
}
