import { villageHeight, villageStreet } from './Village.js';
import { DIVE_SITES, bedDepth, insideChannel, SWIM_DEPTH } from './Waterways.js';
import { COAST_STOPS } from './Transit.js';
import { onByway, shoreAt } from './CoastRoad.js';
import { makeRng, clamp } from '../utils/math.js';

// ---------------------------------------------------------------------------
// World constants. Coordinates: x east, z south, y up. Heading yaw=0 faces +z.
// ---------------------------------------------------------------------------
export const ROAD_W = 14;
export const HWY_W = 22;
export const SIDEWALK = 4;
export const CURB_H = 0.14;
export const PITCH = 70;
export const NB = 6; // Original core width and Eastway road index.
export const EXTENT = 210;
// Signed indices keep the original harbor, shops, saves and mission coordinates fixed.
export const GRID = { west: -3, east: 9, north: -4, south: 6 };
export const BOUNDS = { west: -700, east: 700, north: -708, south: 485 };
export const RUNWAY = { x0: -42, x1: 449, z: -526, halfWidth: 13, links: [0, 420] };
export const inBounds = (x, z, margin = 0) => x >= BOUNDS.west + margin && x <= BOUNDS.east - margin
  && z >= BOUNDS.north + margin && z <= BOUNDS.south - margin;
const stride = GRID.east - GRID.west + 1;
const indexAt = (i, j) => (j - GRID.north) * stride + i - GRID.west;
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
  ...Object.fromEntries(DIVE_SITES.map(site=>[site.id,site])),
  vista: { id: 'vista', name: 'Vista Parkway', color: '#7eb274' },
  downtown: { id: 'downtown', name: 'Midtown', color: '#8492a6' },
  residential: { id: 'residential', name: 'Oakwood', color: '#789e68' },
  industrial: { id: 'industrial', name: 'Eastside Industrial', color: '#8f8474' },
  harbor: { id: 'harbor', name: 'Bayside Harbor', color: '#70a4b8' },
  lantern: { id:'lantern',name:'Lantern Hill',color:'#67b6a4' },
  solara: { id: 'solara', name: 'Solara Beach', color: '#e29b75' },
  heights: { id: 'heights', name: 'Crown Heights', color: '#8299c9' },
  port: { id: 'port', name: 'Port Cobre', color: '#d98753' },
  aviation: { id: 'aviation', name: 'Pacific Airfield', color: '#8fc8cb' },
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
    this._nodeGrid = [];
    this._blockGrid = [];
    this._buildNodes();
    this._buildBlocks(rng);
    // Author extensions with an independent seed after all six original rows.
    this.rng = makeRng(639901);
    this._expand(this.rng);
    for (const {x} of COAST_STOPS) {
      this.props.busStops.push({x,z:220.25,yaw:Math.PI});
      this.colliders.push({x,y:1.3,z:220.25,hx:1.8,hy:1.3,hz:.6});
    }
    this.rng = rng;
    for (const b of this.blocks) {
      const offset = { parking: 0, gas: 0, garage: 19, police: 24, hospital: 28 }[b.type];
      if (offset == null) continue;
      b.driveway = { ...b.lot, z0: b.lot.z0 + offset, x1: b.lot.x1 - (b.type === 'hospital' ? 16 : 0) };
    }
    this._buildHighwayProps(rng);
    this._buildManholes(rng);
    this._buildRings();
  }

  // ---- nodes -------------------------------------------------------------
  _buildNodes() {
    for (let j = GRID.north; j <= GRID.south; j++) {
      for (let i = GRID.west; i <= GRID.east; i++) {
        const node = {
          id: this.nodes.length, i, j, x: lineC(i), z: lineC(j),
          hx: roadWX(i) / 2, hz: ROAD_W / 2,
          off: ((i * 7 + j * 13) % 40 + 40) % 40,
          highway: i === NB,
        };
        this.nodes.push(node);
        this._nodeGrid[indexAt(i, j)] = node;
      }
    }
  }
  node(i, j) {
    if (i < GRID.west || i > GRID.east || j < GRID.north || j > GRID.south) return null;
    return this._nodeGrid[indexAt(i, j)];
  }
  neighbor(node, d) {
    return this.node(node.i + DIRS[d][0], node.j + DIRS[d][1]);
  }
  nearestNode(x, z) {
    const i = clamp(Math.round((x + EXTENT) / PITCH), GRID.west, GRID.east);
    const j = clamp(Math.round((z + EXTENT) / PITCH), GRID.north, GRID.south);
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
  _addBlock(bi, bj, type, district) {
    const x0 = lineC(bi) + roadWX(bi) / 2, x1 = lineC(bi + 1) - roadWX(bi + 1) / 2;
    const z0 = lineC(bj) + ROAD_W / 2, z1 = lineC(bj + 1) - ROAD_W / 2;
    const block = {
      id: this.blocks.length, bi, bj, type, district, x0, x1, z0, z1,
      cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0,
      lot: { x0: x0 + SIDEWALK, x1: x1 - SIDEWALK, z0: z0 + SIDEWALK, z1: z1 - SIDEWALK },
      buildings: [],
    };
    this.blocks.push(block);
    this._blockGrid[indexAt(bi, bj)] = block;
    return block;
  }

  _buildBlocks(rng) {
    for (let j = 0; j < NB; j++) {
      for (let i = 0; i < NB; i++) {
        const type = BLOCK_MAP[j][i];
        this._addBlock(i, j, type, blockDistrict(i, j, type));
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

  _expand(rng) {
    for (let j = GRID.north; j < GRID.south; j++) {
      for (let i = GRID.west; i < GRID.east; i++) {
        if (this.block(i, j)) continue;
        const district = i < 0 && j >= 1 ? 'solara' : i >= NB && j >= 0 ? 'port'
          : j === GRID.north || (i >= NB && j < 0) ? 'aviation' : 'heights';
        const b = this._addBlock(i, j, 'extension', district);
        const building = (kind, dx, dz, w, d, h, color, extra = {}) => this._addBuilding(b, {
          kind, x: b.cx + dx, z: b.cz + dz, w, d, h, color, roof: 0x56616d, ...extra,
        });
        if (['-3,3','-1,1','-2,-2','-3,-2','1,-3','4,-1','7,-2','8,3','6,0'].includes(i + ',' + j)) {
          b.type = 'park';
          for (const sx of [-1,1]) for (const sz of [-1,1]) {
            for (let n=0; n<4; n++) {
              const dx=sx*rng.range(5,21), dz=sz*rng.range(5,21);
              this.trees.push({ x:b.cx+dx,z:b.cz+dz,palm:district==='solara',s:rng.range(1,1.75),tint:rng(),collide:true });
            }
          }
        } else if (district === 'solara') {
          const t = rng.pick([0xf5bfac, 0xbfe7e1, 0xffe1b6, 0xefd7ce]);
          building('apt', 0, -9, rng.range(31, 41), 19, 3.2 * rng.int(4, 10), t, { balconies: true, storefront: true });
          building('mid', -12, 13, 17, 14, 6.4, 0xffead7, { storefront: true });
          this.trees.push({ x: b.cx + 16, z: b.cz + 14, palm: true, s: 1.5, tint: 0.5, collide: true });
        } else if (district === 'heights') {
          const h = (i === 3 && j === -2) ? 134.4 : 3.2 * rng.int(8, 27);
          const color = rng.pick([0x7593b0, 0xc6d6dd, 0x5a7f91, 0xa9abbe, 0x9cb8c4]);
          const side = (i === 3 && j === -2) || rng() < 0.5 ? 1 : -1;
          const wide = (i !== 3 || j !== -2) && rng() < 0.32;
          building('tower', wide ? 0 : -8 * side, wide ? 0 : rng.range(-7, 6), wide ? 35 : rng.range(16,24), rng.range(18, 31), h, color);
          if (!wide) building('mid', 14 * side, rng.range(-11,11), 14, rng.range(14,22), 3.2 * rng.int(3, 8), 0xecdcca, { storefront: true });
        } else if (district === 'port') {
          building('warehouse', -1, -10, 35, 20, rng.range(7, 12), rng.pick([0x8c9da3, 0xbda789, 0xa27865]));
          // Stacks double as collision volumes and map footprints.
          for (const dx of [-13, 0, 13]) {
            building('container', dx, 12, 11.7, 3, rng.int(1, 3) * 2.75, rng.pick([0x227585, 0xb95338, 0xe2ab3b, 0x3c5e94]));
          }
        } else {
          if (j === GRID.north && i === 5) {
            building('tower', 0, 4, 8, 8, 28, 0xdce1e3, { control: true });
          } else if (j === GRID.north) {
            building('warehouse', 0, 8, 38, 24, 11, 0xb5c4ca, { hangar: true });
          } else building('mid', 0, 0, 29, 31, rng.int(2, 6) * 3.2, 0x9cacbd, { storefront: true });
        }
        this._genStreetProps(b, rng);
      }
    }
    for (let n = 0; n < 890; n++) {
      const x=rng.range(-697,697), z=rng.range(-700,200);
      if (Math.abs(x)<444 && z>-510 || (x>-65 && x<472 && z>-554) || onByway(x,z,12) || insideChannel(x,z,4)) continue;
      this.trees.push({x,z,s:rng.range(1.15,2.2),palm:z>115,tint:rng(),collide:true});
    }
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = sign * (225 + i * 17);
        if (Math.abs(x + 265) < 23 || (sign > 0 && i % 4 !== 0)) continue;
        this.trees.push({ x, z: rng.range(226, 232), palm: true, s: rng.range(1, 1.54), tint: rng(), collide: true });
      }
    }
  }

  block(bi, bj) {
    if (bi < GRID.west || bj < GRID.north || bi >= GRID.east || bj >= GRID.south) return null;
    return this._blockGrid[indexAt(bi, bj)] ?? null;
  }
  blockAt(x, z) {
    const bi = Math.floor((x + EXTENT) / PITCH), bj = Math.floor((z + EXTENT) / PITCH);
    const b = this.block(bi, bj);
    if (b && x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return b;
    return null;
  }

  districtAt(x, z) {
    if(villageHeight(x,z))return DISTRICT_META.lantern;
    if (z > 310) for (const site of DIVE_SITES) {
      if (Math.hypot(site.x-x,site.z-z)<65) return site;
    }
    if (Math.abs(x)>455 || z < -551 || (x < -50 && z < -500)) return DISTRICT_META.vista;
    if (z < lineC(GRID.north) - 7 && x >= RUNWAY.x0) return DISTRICT_META.aviation;
    if (Math.abs(x - lineC(NB)) < HWY_W / 2 && z < 217) return DISTRICT_META.highway;
    if (z >= 210) return x < -210 ? DISTRICT_META.solara : x > 221 ? DISTRICT_META.port : DISTRICT_META.harbor;
    const b = this.blockAt(x, z);
    if (b) return DISTRICT_META[b.district] || DISTRICT_META.downtown;
    const bi = clamp(Math.floor((x + EXTENT) / PITCH), GRID.west, GRID.east - 1);
    const bj = clamp(Math.floor((z + EXTENT) / PITCH), GRID.north, GRID.south - 1);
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
    // Keep all highway furniture outside the new east-west intersections.
    for (let j = GRID.north; j < GRID.south; j++) {
      const z = lineC(j) + PITCH / 2;
      this.lamps.push({ x: hx + half + 1.2, z, dx: -1, dz: 0, highway: true });
      this.colliders.push({ x: hx + half + 1.2, y: 3, z, hx: 0.22, hy: 3, hz: 0.22 });
      // Highway concrete Jersey barriers along the east shoulder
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
      if (node.i < GRID.east && rng.chance(0.5)) {
        this.props.manholes.push({ x: node.x + PITCH * 0.5 + rng.range(-8, 8), z: node.z + rng.range(-3, 3) });
      }
      if (node.j < GRID.south && rng.chance(0.5)) {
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
    // Keep the block indices stable for crosswalks. These paths stay on the
    // pedestrian side of the waterfront road and clear of the ride and cranes.
    const promenade = (x0, x1, z0, z1) => {
      const W = x1 - x0, H = z1 - z0;
      const ring = { id: this.rings.length, block:null, x0, x1, z0, z1, W, H, P:2*(W+H) };
      this.rings.push(ring);
      return ring;
    };
    this.beachRing = promenade(-195, 195, 225.5, 250);
    // End the boardwalk paths on either side of the bridge approach.
    promenade(-273, 413, 218.3, 223.9);
    promenade(-375, -343, 231, 255);    // Beach club
    promenade(-272, -249, 228, 258);    // Solara plaza
    promenade(230, 413, 229, 260);      // Port Cobre
    promenade(-413, -287, 218.3, 223.9); // West boardwalk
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
    return this.waterDepthAt(x,z)>0;
  }

  // Water beneath a bridge, pier or the lighthouse causeway is inaccessible.
  waterDepthAt(x,z) {
    if (z<224 && Math.abs(x)<430) return 0;
    const depth=bedDepth(x,z);
    if (!depth || onByway(x,z) || (z>=217 && z<=224)) return 0;
    return this.deckY(x,z) ? 0 : depth;
  }

  deckY(x,z) {
    const height=villageHeight(x,z);
    if(height)return height;
    const p = this.beach?.pier;
    if (p && Math.abs(x-p.x)<=p.w/2 && z>=p.z0 && z<=p.z1) return p.y;
    const mp = this.beach?.marinaPier;
    if (mp && Math.abs(x-mp.x)<=mp.w/2 && z>=mp.z0 && z<=mp.z1) return mp.y;
    const lh = this.beach?.lighthouse;
    if (lh && Math.abs(x-lh.x)<=4.25 && z>=SHORE_Z-4 && z<=lh.z+4) return .6;
    return 0;
  }

  // NPCs move in the horizontal plane and float once they lose their footing.
  characterY(x,z) {
    return Math.max(-SWIM_DEPTH,this.groundY(x,z));
  }

  onDriveway(block, x, z) {
    const a = block.driveway;
    return !!a && x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1;
  }

  /** Ground material for footsteps, dust, splashes and grip. */
  surfaceAt(x, z) {
    if(villageStreet(x,z))return 'asphalt';
    if (this.deckY(x,z)) return x>175 ? 'concrete' : 'wood';
    if (this.inWater(x,z)) return 'water';
    if (x>=-371 && x<=-346 && z>=235 && z<=253) return 'wood';
    if (z >= 217 && z <= 224) return 'wood';
    if (z > 224) return (x >= 225 && x <= 420) || (x >= -276 && x <= -250 && z <= 261) ? 'concrete' : 'sand';
    if (this.isGrass(x, z)) return 'grass';
    const b = this.blockAt(x, z);
    if (b) {
      return this.onDriveway(b, x, z) ? 'asphalt' : 'concrete';
    }
    return this.onRoad(x, z) ? 'asphalt' : 'grass';
  }

  /** Visual surface Y at (x,z): accounts for curbs, drive-in lots, boardwalk, and piers. */
  groundY(x, z) {
    const deck=this.deckY(x,z);
    if (deck) return deck;
    const depth=this.waterDepthAt(x,z);
    if (depth) return -depth;
    if (x>=-371 && x<=-346 && z>=235 && z<=253) return 0.073;
    if (z >= 217 && z <= 224) return 0.1;
    const b = this.blockAt(x, z);
    if (b) {
      return this.onDriveway(b, x, z) ? 0.085 : CURB_H;
    }
    if (this.onRoad(x, z)) return 0.04;
    if (z > 224 && z <= shoreAt(x) + 8) {
      if (x >= 225 && x <= 420 && z <= shoreAt(x)) return 0.057;
      if (x >= -276 && x <= -250 && z <= 261) return 0.045;
      return 0.02;
    }
    return 0;
  }

  /** True when (x,z) sits on grass (park, residential lawns, outer greenbelt). */
  isGrass(x, z) {
    if (z >= 216 || insideChannel(x,z)) return false;
    if (Math.abs(x - lineC(NB)) < HWY_W / 2 + 2 && z>-500) return false;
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
    return inBounds(x, z);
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
    if(villageStreet(x,z))return true;
    if ((Math.abs(x)>414 || z<-483) && onByway(x,z)) return true;
    if (z < lineC(GRID.north) - 7) {
      return (Math.abs(z - RUNWAY.z) <= RUNWAY.halfWidth && x >= RUNWAY.x0 && x <= RUNWAY.x1)
        || (z >= RUNWAY.z && RUNWAY.links.some(link => Math.abs(x - link) <= 7));
    }
    return z <= lineC(GRID.south) + 7 && x >= lineC(GRID.west) - 7 && x <= lineC(GRID.east) + 7
      && !this.blockAt(x, z);
  }
}
