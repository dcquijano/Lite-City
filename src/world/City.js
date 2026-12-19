import { DiveSites } from './DiveSites.js';
import { bedDepth, buildTerrain, channelGeometry } from './Waterways.js';
import { BeachClub } from './BeachClub.js';
import { buildByways, shoreAt } from './CoastRoad.js';
import * as THREE from 'three';
import { DistrictLandmarks } from './DistrictLandmarks.js';
import { GeoBuilder } from '../utils/GeoBuilder.js';
import { makeSignTexture } from '../core/Assets.js';
import { settings } from '../core/Settings.js';
import { disposeObject } from '../utils/dispose.js';
import {
  DIRS, ROAD_W, CURB_H, NB, RING_INSET, BOUNDS, GRID, RUNWAY, SHORE_Z, EXTENT,
  lineC, roadWX, rightOf,
} from './CityLayout.js';
import { decorateBuilding, decorateSpecials, decorateBeach, addAtlasQuad } from './Landmarks.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const _o = new THREE.Object3D();
const _c = new THREE.Color();
const _zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
const _lampM = new THREE.Matrix4();
const CHUNK_RELEASE_MARGIN = 45;
const DETAIL_LOD_HYSTERESIS = 8;
const MAX_CHUNK_RELEASES_PER_FRAME = 2;

function instanced(geo, mat, matrices, colors = null) {
  if (!matrices.length) return null;
  const m = new THREE.InstancedMesh(geo, mat, matrices.length);
  for (let i = 0; i < matrices.length; i++) {
    m.setMatrixAt(i, matrices[i]);
    if (colors) m.setColorAt(i, _c.set(colors[i]));
  }
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
  m.computeBoundingSphere();
  return m;
}

function matrixAt(x, y, z, ry = 0, sx = 1, sy = sx, sz = sx) {
  _o.position.set(x, y, z);
  _o.rotation.set(0, ry, 0);
  _o.scale.set(sx, sy, sz);
  _o.updateMatrix();
  return _o.matrix.clone();
}

/** Deterministic 2D hash in [0, 1). */
function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Builds all static & animated world geometry + colliders from CityLayout. */
export class City {
  constructor(game) {
    this.game = game;
    this.layout = game.layout;
    this.assets = game.assets;
    this.physics = game.physics;
    this.scene = game.scene;
    this.root = new THREE.Group();
    this.root.name = 'city';
    this.scene.add(this.root);
    this.chunks = [];
    this.treeMeshes = [];
    this.palmMeshes = [];
    this.propMeshes = [];
    this.boats = [];
    this.streetLights = [];
    this._streetLightLimit = 0;
    this._bestLamps = new Array(6);
    this._bestLampD = new Float32Array(6);
    this._lightUpdateT = 0;
    this.grassMesh = null;
    this._grassCellX = 1e9;
    this._grassCellZ = 1e9;
    this.trafficHeads = [];
    this.headLamps = null;
    this.receivers = [];
    this.casters = [];
    this.signTextures = new Map();
  }

  async build(progress = () => {}) {
    const { layout } = this;
    const ctxG = {
      D: new GeoBuilder(), F: new GeoBuilder(), P: new GeoBuilder(), A: new GeoBuilder(), G: new GeoBuilder(),
      W: new GeoBuilder(), S: new GeoBuilder(), N: new GeoBuilder(), signs: [],
      col: (x, y, z, hx, hy, hz) => this.physics.addStaticBox(x, y, z, hx, hy, hz, null, true),
    };

    progress(0.0, 'Laying roads & curbs…');
    this._ground();
    this.dives = new DiveSites(this);
    this._roads(ctxG);
    await tick();

    progress(0.18, 'Raising modular buildings…');
    let n = 0;
    for (const b of layout.blocks) {
      this._block(b, ctxG);
      if (++n % 6 === 0) {
        progress(0.18 + 0.34 * (n / layout.blocks.length), 'Raising modular buildings…');
        await tick();
      }
    }

    progress(0.55, 'Decorating districts & harbor…');
    decorateSpecials(ctxG, layout);
    decorateBeach(ctxG, layout);
    this.club = new BeachClub(this,ctxG);
    this.landmarks = new DistrictLandmarks(this, ctxG);
    this._boats();
    this._horizon();
    await tick();

    progress(0.7, 'Planting foliage & street props…');
    this._vegetation();
    this._props(ctxG);
    await tick();

    progress(0.84, 'Wiring traffic lights…');
    this._trafficLights();
    this._initLightPool();
    await tick();

    progress(0.92, 'Finalising world…');
    this._flush(ctxG);
    this._colliders();
    this.applyQuality();
    progress(1, 'City ready');
  }

  _mesh(builder, mat, name, { cast = false, receive = false, parent = this.root } = {}) {
    if (!builder.vertexCount) return null;
    const mesh = new THREE.Mesh(builder.build(), mat);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.userData.cast = cast;
    mesh.userData.receive = receive;
    parent.add(mesh);
    if (cast) this.casters.push(mesh);
    if (receive) this.receivers.push(mesh);
    return mesh;
  }

  // ---- ground, wet sand & ocean water -------------------------------------
  _ground() {
    const M = this.assets.mat;
    const g = new GeoBuilder(), sand = new GeoBuilder(), wet = new GeoBuilder();
    buildTerrain(g,sand,wet);
    this.physics.addTerrain([g,sand,wet]);
    this._mesh(g, M.grass, 'grass', { receive: true });
    this._mesh(sand, M.sand, 'sand', { receive: true });
    this._mesh(wet, M.wetSand, 'wetSand', { receive: true });

    // Subdivided ocean plane for smooth waves, scrolling normal maps, Fresnel & shore foam
    const wGeo = new THREE.PlaneGeometry(1800, 680, 180, 40);
    wGeo.rotateX(-Math.PI / 2);
    const {uv,position} = wGeo.attributes;
    const depth=new Float32Array(position.count);
    for (let i=0; i<position.count; i++) {
      // Concentrate vertices on the wading shelf and the offshore drop-off.
      const x=position.getX(i), t=(position.getZ(i)+340)/680;
      const distance=680*t*t;
      depth[i]=bedDepth(x,shoreAt(x)+distance);
      position.setZ(i,distance-340+shoreAt(x)-SHORE_Z);
      uv.setXY(i,uv.getX(i)*75,(1-t*t)*32);
    }
    wGeo.setAttribute('coastDepth',new THREE.BufferAttribute(depth,1));
    const water = new THREE.Mesh(wGeo, M.water);
    water.name = 'water';
    water.position.set(0, 0.09, SHORE_Z + 340);
    water.matrixAutoUpdate = false;
    water.updateMatrix();
    water.renderOrder = 1;
    this.root.add(water);
    this.water = water;
    const river = new THREE.Mesh(channelGeometry(),M.water);
    river.name='Vista waterways';
    river.renderOrder=1;
    this.root.add(river);

    // World bounds
    const { west, east, north, south } = BOUNDS;
    const x = (west + east) / 2, z = (north + south) / 2;
    for (const edge of [north - 5, south + 5]) this.physics.addStaticBox(x, -5, edge, east - x + 10, 35, 5);
    for (const edge of [west - 5, east + 5]) this.physics.addStaticBox(edge, -5, z, 5, 35, south - z);
  }

  // ---- roads, real 14cm curbs, markings & manholes ------------------------
  _roads(ctx) {
    const { layout } = this;
    const R = new GeoBuilder(); // asphalt
    const S = new GeoBuilder(); // sidewalks
    const C = new GeoBuilder(); // granite curb edges
    const P = ctx.P;
    const YR = 0.04;

    for (let i = GRID.west; i <= GRID.east; i++) {
      const zEnd = lineC(GRID.north) - ROAD_W / 2;
      R.flat(lineC(i) - roadWX(i) / 2, zEnd, lineC(i) + roadWX(i) / 2, EXTENT + ROAD_W / 2, YR, 0xffffff, 1 / 9);
    }
    for (let j = GRID.north; j <= GRID.south; j++) {
      R.flat(lineC(GRID.west) - ROAD_W / 2, lineC(j) - ROAD_W / 2, lineC(GRID.east) + ROAD_W / 2, lineC(j) + ROAD_W / 2, YR, 0xffffff, 1 / 9);
    }

    const { x0, x1, z, halfWidth, links } = RUNWAY;
    R.flat(x0, z - halfWidth, x1, z + halfWidth, YR, 0xffffff, 1 / 9);
    for (const x of links) R.flat(x - 7, z + halfWidth, x + 7, lineC(GRID.north) - 7, YR, 0xffffff, 1 / 9);
    for (let x = x0 + 22; x < x1 - 22; x += 18) P.flat(x, z - 0.33, x + 9, z + 0.33, 0.055, 0xfff7db);
    for (const x of [x0 + 4, x1 - 17]) {
      for (let k = -5; k <= 5; k++) if (k) P.flat(x, z + k * 2 - 0.55, x + 13, z + k * 2 + 0.55, 0.055, 0xffffff);
    }
    for (const edge of [z - 12, z + 12]) P.flat(x0, edge, x1, edge + 0.25, 0.055, 0xffe9a5);

    // Sidewalk slabs at real curb height (CURB_H = 0.14m) with stone curb border lip
    const curbCol = 0xcfd0ca;
    const cw = 0.28;
    for (const b of layout.blocks) {
      // Leave driveways open. A full-height slab would cover the asphalt,
      // parking lines and contact shadows on the lowered lots.
      const lot = b.driveway;
      const slab = (x0, z0, x1, z1) => S.flat(x0, z0, x1, z1, CURB_H, 0xffffff, 1 / 3.5);
      if (!lot) slab(b.x0, b.z0, b.x1, b.z1);
      else {
        slab(b.x0, b.z0, b.x1, lot.z0);
        slab(b.x0, lot.z1, b.x1, b.z1);
        slab(b.x0, lot.z0, lot.x0, lot.z1);
        slab(lot.x1, lot.z0, b.x1, lot.z1);
      }
      // Perimeter curb stones (vertical curb drop + chamfered lighter top rim)
      C.box(b.cx, 0.02, b.z0 + cw / 2, b.w, CURB_H - 0.015, cw, curbCol, { noBottom: true });
      C.box(b.cx, 0.02, b.z1 - cw / 2, b.w, CURB_H - 0.015, cw, curbCol, { noBottom: true });
      C.box(b.x0 + cw / 2, 0.02, b.cz, cw, CURB_H - 0.015, b.d - cw * 2, curbCol, { noBottom: true });
      C.box(b.x1 - cw / 2, 0.02, b.cz, cw, CURB_H - 0.015, b.d - cw * 2, curbCol, { noBottom: true });
    }
    buildByways(R,ctx);
    for (const b of layout.blocks) {
      if (b.type !== 'park' || b === layout.specials.park) continue;
      const L=b.lot;
      ctx.G.flat(L.x0,L.z0,L.x1,L.z1,0.147,0xffffff,1/9);
      ctx.D.flat(b.cx-2.4,L.z0,b.cx+2.4,L.z1,0.15,0xe3d2b1);
      ctx.D.flat(L.x0,b.cz-2.4,L.x1,b.cz+2.4,0.151,0xe3d2b1);
    }
    this._mesh(R, this.assets.mat.road, 'roads', { receive: true });
    this._mesh(S, this.assets.mat.pavement, 'sidewalks', { receive: true });
    this._mesh(C, this.assets.mat.vertex, 'curbs', { receive: true });

    // Road lane markings
    const Y = 0.058;
    const white = 0xe8eae6, yellow = 0xe5b828;
    const dash = (x0, z0, x1, z1, color, w = 0.2) => {
      const dx = x1 - x0, dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      const nx = dx / len, nz = dz / len;
      const step = 7, dl = 3.2;
      for (let s = 1; s + dl < len - 1; s += step) {
        const ax = x0 + nx * s, az = z0 + nz * s, bx = x0 + nx * (s + dl), bz = z0 + nz * (s + dl);
        P.flat(Math.min(ax, bx) - (nz ? w / 2 : 0), Math.min(az, bz) - (nx ? w / 2 : 0),
          Math.max(ax, bx) + (nz ? w / 2 : 0), Math.max(az, bz) + (nx ? w / 2 : 0), Y, color);
      }
    };
    const solid = (x0, z0, x1, z1, color, w = 0.2) => {
      P.flat(Math.min(x0, x1) - (x0 === x1 ? w / 2 : 0), Math.min(z0, z1) - (z0 === z1 ? w / 2 : 0),
        Math.max(x0, x1) + (x0 === x1 ? w / 2 : 0), Math.max(z0, z1) + (z0 === z1 ? w / 2 : 0), Y, color);
    };

    for (let i = GRID.west; i <= GRID.east; i++) {
      const w = roadWX(i);
      for (let j = GRID.north; j < GRID.south; j++) {
        const z0 = lineC(j) + 7, z1 = lineC(j + 1) - 7, x = lineC(i);
        if (i === NB) {
          solid(x - 0.24, z0, x - 0.24, z1, yellow, 0.16);
          solid(x + 0.24, z0, x + 0.24, z1, yellow, 0.16);
          dash(x - 5.2, z0, x - 5.2, z1, white, 0.15);
          dash(x + 5.2, z0, x + 5.2, z1, white, 0.15);
        } else dash(x, z0, x, z1, yellow);
        solid(x - w / 2 + 0.55, z0, x - w / 2 + 0.55, z1, white, 0.15);
        solid(x + w / 2 - 0.55, z0, x + w / 2 - 0.55, z1, white, 0.15);
      }
    }
    for (let j = GRID.north; j <= GRID.south; j++) {
      const z = lineC(j);
      for (let i = GRID.west; i < GRID.east; i++) {
        const x0 = lineC(i) + roadWX(i) / 2, x1 = lineC(i + 1) - roadWX(i + 1) / 2;
        dash(x0, z, x1, z, yellow);
        solid(x0, z - 6.45, x1, z - 6.45, white, 0.15);
        solid(x0, z + 6.45, x1, z + 6.45, white, 0.15);
      }
    }

    // Crosswalks, stop bars & painted lane arrows
    for (const node of layout.nodes) {
      for (let d = 0; d < 4; d++) {
        if (!layout.neighbor(node, d)) continue;
        const [dx, dz] = DIRS[d];
        const half = layout.halfLen(node, d);
        const c = half + RING_INSET;
        const cx = node.x + dx * c, cz = node.z + dz * c;
        const perpHalf = d % 2 === 0 ? node.hz : node.hx;
        for (let k = -perpHalf + 0.9; k <= perpHalf - 0.8; k += 1.45) {
          if (d % 2 === 0) P.flat(cx - 1.5, node.z + k - 0.34, cx + 1.5, node.z + k + 0.34, Y, white);
          else P.flat(node.x + k - 0.34, cz - 1.5, node.x + k + 0.34, cz + 1.5, Y, white);
        }
        // Stop line + approach lane arrow
        const din = (d + 2) % 4;
        const [rx, rz] = rightOf(din);
        const lo = layout.laneOff(node, din);
        const sd = half + 4.5;
        const sx = node.x + dx * sd + rx * lo, sz = node.z + dz * sd + rz * lo;
        if (d % 2 === 0) P.flat(sx - 0.24, sz - 1.7, sx + 0.24, sz + 1.7, Y, white);
        else P.flat(sx - 1.7, sz - 0.24, sx + 1.7, sz + 0.24, Y, white);
        // Subtle painted arrow 11 m back from stop line
        const ad = half + 11.5;
        const ax = node.x + dx * ad + rx * lo, az = node.z + dz * ad + rz * lo;
        const fdx = -dx, fdz = -dz; // direction of travel into intersection
        const pTail = [ax - fdx * 1.4, Y, az - fdz * 1.4];
        const pMid = [ax + fdx * 0.4, Y, az + fdz * 0.4];
        const pTip = [ax + fdx * 1.6, Y, az + fdz * 1.6];
        P.quad(
          [pTail[0] - rx * 0.16, Y, pTail[2] - rz * 0.16],
          [pTail[0] + rx * 0.16, Y, pTail[2] + rz * 0.16],
          [pMid[0] + rx * 0.16, Y, pMid[2] + rz * 0.16],
          [pMid[0] - rx * 0.16, Y, pMid[2] - rz * 0.16],
          0xd6dad4,
        );
        P.tri(
          [pMid[0] - rx * 0.55, Y, pMid[2] - rz * 0.55],
          [pMid[0] + rx * 0.55, Y, pMid[2] + rz * 0.55],
          pTip,
          0xd6dad4,
        );
      }
    }

    // Instanced cast-iron manhole covers on roads
    const manholes = layout.props.manholes.map((m) => matrixAt(m.x, 0.052, m.z, hash2(m.x, m.z) * 6.28, 0.92, 1, 0.92));
    const mh = instanced(this.assets.geo.plane, this.assets.mat.manhole, manholes);
    if (mh) { mh.receiveShadow = true; this.receivers.push(mh); this.root.add(mh); }
  }

  // ---- modular building chunks with per-block detail LOD ------------------
  _block(b, ctxG) {
    const { assets } = this;
    const F = new GeoBuilder();
    const D = new GeoBuilder();
    const ctxB = { D, S: ctxG.S, N: ctxG.N };
    for (const bd of b.buildings) {
      const opt = { facade: true, uo: bd.uo, top: bd.roof };
      if (bd.kind === 'container' || bd.hangar) {
        F.box(bd.x, 0, bd.z, bd.w, bd.h, bd.d, bd.color);
        const face = bd.z + (bd.hangar ? -1 : 1) * bd.d / 2;
        const w = bd.hangar ? 27 : bd.w;
        if (bd.hangar) D.box(bd.x, 0, face, w, 9, 0.18, 0x47586b);
        for (let x = -w / 2; x <= w / 2; x += bd.hangar ? 3 : 0.58) {
          D.box(bd.x + x, 0, face, 0.12, bd.h, 0.32, bd.hangar ? 0xaebcc7 : bd.color);
        }
        for (let y = 0; y < bd.h; y += 2.75) D.box(bd.x, y, bd.z, bd.w + 0.08, 0.16, bd.d + 0.1, 0x364558);
      } else if (bd.gable) {
        F.box(bd.x, bd.y0, bd.z, bd.w, bd.h, bd.d, bd.color, { facade: true, uo: bd.uo, noTop: true });
        F.gable(bd.x, bd.y0 + bd.h, bd.z, bd.w, bd.d, bd.roofH || 2.5, bd.roof, bd.alongX, 0.5);
      } else {
        F.box(bd.x, bd.y0, bd.z, bd.w, bd.h, bd.d, bd.color, opt);
      }
      if (bd.kind !== 'container' && !bd.hangar) decorateBuilding(ctxB, bd);
      if (bd.collide) this.physics.addStaticBox(bd.x, bd.h / 2, bd.z, bd.w / 2, bd.h / 2, bd.d / 2);
    }
    const group = new THREE.Group();
    group.name = 'block' + b.id;
    this.root.add(group);
    const fm = this._mesh(F, assets.mat.building, 'bld', { cast: true, receive: true, parent: group });
    const dm = this._mesh(D, assets.mat.vertex, 'dec', { cast: false, receive: true, parent: group });
    this.chunks.push({ group, bld: fm, dec: dm, x: b.cx, z: b.cz, block: b, facadeRetained: false, detailRetained: false });
  }

  // ---- vegetation: alpha-tested trees, palms, bushes & near-player grass --
  _vegetation() {
    const { layout, assets } = this;
    const M = assets.mat;

    // 1. Deciduous tree: branched trunk + crossed alpha-tested foliage cluster cards
    const tb = new GeoBuilder();
    tb.cyl(0, 0, 0, 0.24, 0.14, 2.7, 6, 0x5d432c);
    tb.boxR(0.32, 1.9, 0.08, 0.12, 1.35, 0.12, 0.4, 0x563e28);
    tb.boxR(-0.28, 2.1, -0.1, 0.11, 1.2, 0.11, -0.5, 0x563e28);
    const trunkGeo = tb.build();

    const lb = new GeoBuilder();
    const addCard = (cx, cy, cz, w, h, yaw) => {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const hw = w / 2, hh = h / 2;
      lb.quadUV(
        [cx - hw * c, cy - hh, cz + hw * s],
        [cx + hw * c, cy - hh, cz - hw * s],
        [cx + hw * c, cy + hh, cz - hw * s],
        [cx - hw * c, cy + hh, cz + hw * s],
        0, 0, 1, 1, 0xffffff,
      );
    };
    // Lower fuller canopy tier + upper crown cluster (crossed cards for full 3D volume)
    for (let k = 0; k < 4; k++) addCard(0, 3.65, 0, 3.8, 3.2, (k / 4) * Math.PI);
    addCard(0.65, 4.4, 0.45, 2.6, 2.3, 0.5);
    addCard(-0.6, 4.5, -0.4, 2.5, 2.2, 2.1);
    addCard(0, 5.05, 0, 2.4, 2.0, 1.15);
    const leafGeo = lb.build();

    // Group deciduous trees into 4 spatial quadrants for optimal frustum culling & low draw calls
    const quadMats = [[], [], [], []];
    const quadCols = [[], [], [], []];
    const palmMats = [];
    const treeTints = [0xd8f0c8, 0xc7e6b5, 0xe2efb8, 0xb8dca8, 0xd4e2a8];

    for (const t of layout.trees) {
      const gy = layout.groundY(t.x, t.z);
      const ry = hash2(t.x, t.z) * Math.PI * 2;
      const sy = t.s * (0.9 + hash2(t.z, t.x) * 0.28);
      const m = matrixAt(t.x, gy, t.z, ry, t.s, sy, t.s);
      if (t.palm) {
        palmMats.push(m);
      } else {
        const qi = (t.x >= 0 ? 1 : 0) + (t.z >= 0 ? 2 : 0);
        quadMats[qi].push(m);
        quadCols[qi].push(treeTints[Math.floor((t.tint ?? 0.5) * treeTints.length) % treeTints.length]);
      }
      if (t.collide) this.physics.addStaticBox(t.x, 1.2, t.z, 0.22 * t.s, 1.2, 0.22 * t.s, null, true);
    }

    for (let q = 0; q < 4; q++) {
      const tr = instanced(trunkGeo, M.vertex, quadMats[q]);
      const lf = instanced(leafGeo, M.leaf, quadMats[q], quadCols[q]);
      if (tr) { this.root.add(tr); this.treeMeshes.push(tr); }
      if (lf) { this.root.add(lf); this.treeMeshes.push(lf); }
    }

    // 2. Waterfront Palms: smoothly lofted curved trunk + two tiers of arched fronds
    const ptb = new GeoBuilder();
    const rings = 6, sides = 7;
    const ringPt = (i, k) => {
      const t = i / rings;
      const cx = t * t * 0.72;
      const cy = t * 6.3;
      const r = 0.24 - t * 0.12;
      const a = (k / sides) * Math.PI * 2;
      return [cx + Math.cos(a) * r, cy, Math.sin(a) * r];
    };
    for (let i = 0; i < rings; i++) {
      const col = i % 2 ? 0x8d6e46 : 0x7d5f3b;
      for (let k = 0; k < sides; k++) {
        const k1 = (k + 1) % sides;
        ptb.quad(ringPt(i, k1), ringPt(i, k), ringPt(i + 1, k), ringPt(i + 1, k1), col);
      }
    }
    const px = 0.72, py = 6.3;
    const palmTrunkGeo = ptb.build();

    const pfb = new GeoBuilder();
    const crownX = px, crownY = py - 0.1;
    for (let f = 0; f < 16; f++) {
      const ang = (f / 16) * Math.PI * 2;
      const upper = f % 2 === 1;
      const lift = upper ? 1.32 : 0.60;
      const droop = (upper ? 0.56 : 1.96) + Math.sin(f * 3.7) * 0.36;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const rx = -sa, rz = ca;
      const len = (upper ? 3.3 : 4.3) + Math.cos(f * 2.4) * 0.45;
      const w = upper ? 1.44 : 1.75;
      const nS = 5;
      for (let s = 0; s < nS; s++) {
        const t0 = s / nS, t1 = (s + 1) / nS;
        const d0 = t0 * len, d1 = t1 * len;
        const y0 = crownY + Math.sin(t0 * Math.PI * 0.72) * lift - t0 * t0 * droop;
        const y1 = crownY + Math.sin(t1 * Math.PI * 0.72) * lift - t1 * t1 * droop;
        const hw0 = w * 0.5 * (0.65 + 0.35 * Math.sin(t0 * Math.PI));
        const hw1 = w * 0.5 * (0.65 + 0.35 * Math.sin(t1 * Math.PI));
        pfb.quadUV(
          [crownX + ca * d0 - rx * hw0, y0, sa * d0 - rz * hw0],
          [crownX + ca * d0 + rx * hw0, y0, sa * d0 + rz * hw0],
          [crownX + ca * d1 + rx * hw1, y1, sa * d1 + rz * hw1],
          [crownX + ca * d1 - rx * hw1, y1, sa * d1 - rz * hw1],
          0, t0, 1, t1, 0xffffff,
        );
      }
    }
    const palmLeafGeo = pfb.build();
    const pTrunk = instanced(palmTrunkGeo, M.vertex, palmMats);
    const pLeaf = instanced(palmLeafGeo, M.palmLeaf, palmMats);
    if (pTrunk) { this.root.add(pTrunk); this.palmMeshes.push(pTrunk); }
    if (pLeaf) { this.root.add(pLeaf); this.palmMeshes.push(pLeaf); }

    // 3. Low Bushes / Shrubs (1 draw call)
    const bb = new GeoBuilder();
    for (let k = 0; k < 3; k++) {
      const yaw = (k / 3) * Math.PI;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      bb.quadUV([-0.85 * c, 0, 0.85 * s], [0.85 * c, 0, -0.85 * s], [0.85 * c, 1.25, -0.85 * s], [-0.85 * c, 1.25, 0.85 * s], 0, 0, 1, 1, 0xffffff);
    }
    const bushGeo = bb.build();
    const bushMats = [], bushCols = [];
    for (const b of layout.bushes) {
      bushMats.push(matrixAt(b.x, layout.groundY(b.x, b.z), b.z, hash2(b.x, b.z) * 6.28, b.s, b.s * 0.9, b.s));
      bushCols.push(treeTints[Math.floor(hash2(b.z, b.x) * treeTints.length)]);
    }
    const bushMesh = instanced(bushGeo, M.leaf, bushMats, bushCols);
    if (bushMesh) { this.root.add(bushMesh); this.propMeshes.push(bushMesh); }

    // 4. Pooled near-player Grass Tufts (1 draw call, updated when player walks across grass)
    const gb = new GeoBuilder();
    for (let k = 0; k < 2; k++) {
      const yaw = (k / 2) * Math.PI + 0.4;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      gb.quadUV([-0.38 * c, 0, 0.38 * s], [0.38 * c, 0, -0.38 * s], [0.38 * c, 0.55, -0.38 * s], [-0.38 * c, 0.55, 0.38 * s], 0, 0, 1, 1, 0xffffff);
    }
    const grassGeo = gb.build();
    this.grassMax = 360;
    this.grassMesh = new THREE.InstancedMesh(grassGeo, M.grassTuft, this.grassMax);
    this.grassMesh.frustumCulled = false;
    this.grassMesh.count = 0;
    this.root.add(this.grassMesh);
  }

  // ---- streetlights, instanced street props, billboards & power lines -----
  _props(ctx) {
    const { layout, assets } = this;
    const M = assets.mat;

    // 1. Detailed Streetlights (tapered pole + plinth + arm + housing + glow pool)
    const lb = new GeoBuilder();
    lb.cyl(0, 0, 0, 0.22, 0.19, 0.45, 6, 0x7a7e84); // concrete base plinth
    lb.cyl(0, 0.45, 0, 0.12, 0.08, 6.75, 6, 0x4b515a);
    lb.box(0.85, 7.12, 0, 1.85, 0.11, 0.12, 0x4b515a);
    lb.box(1.72, 7.04, 0, 0.72, 0.14, 0.34, 0x3b4048);
    const poleGeo = lb.build();

    const hb = new GeoBuilder();
    hb.box(1.72, 6.95, 0, 0.64, 0.08, 0.28, 0xffffff, { bottom: true });
    const headGeo = hb.build();

    const poles = [], glows = [], cones = [];
    for (const l of layout.lamps) {
      const th = Math.atan2(-l.dz, l.dx);
      const sy = l.highway ? 1.25 : 1.0;
      const gy = layout.groundY(l.x, l.z);
      poles.push(matrixAt(l.x, gy, l.z, th, 1, sy, 1));
      _o.position.set(l.x + l.dx * 1.9, 0.08, l.z + l.dz * 1.9);
      _o.rotation.set(0, 0, 0);
      _o.scale.set(l.highway ? 16 : 13, 1, l.highway ? 16 : 13);
      _o.updateMatrix();
      glows.push(_o.matrix.clone());
      // Volumetric light cone suspended directly under the lamp head
      const ch = l.highway ? 8.3 : 6.7;
      _o.position.set(l.x + l.dx * 1.72, gy + ch * 0.52, l.z + l.dz * 1.72);
      _o.rotation.set(0, 0, 0);
      _o.scale.set(l.highway ? 1.2 : 1, ch, l.highway ? 1.2 : 1);
      _o.updateMatrix();
      cones.push(_o.matrix.clone());
    }
    const poleMesh = instanced(poleGeo, M.vertex, poles);
    const headMesh = instanced(headGeo, M.lampHead, poles);
    const glowMesh = instanced(assets.geo.plane, M.glow, glows);
    const coneGeo = new THREE.CylinderGeometry(0.28, 3.3, 1, 9, 1, true);
    const coneMesh = instanced(coneGeo, M.lampCone, cones);
    for (const m of [poleMesh, headMesh, glowMesh, coneMesh]) if (m) this.root.add(m);
    if (glowMesh) glowMesh.renderOrder = 2;
    if (coneMesh) { coneMesh.renderOrder = 3; coneMesh.visible = false; }
    this.lampConeMesh = coneMesh;
    this.glowMesh = glowMesh;

    const addProp = (geo, mats, cols = null) => {
      const m = instanced(geo, M.vertex, mats, cols);
      if (m) {
        m.receiveShadow = true;
        this.receivers.push(m);
        this.root.add(m);
        this.propMeshes.push(m);
      }
      return m;
    };
    const P = layout.props;

    // 2. Fire Hydrants
    const hydB = new GeoBuilder();
    hydB.cyl(0, 0, 0, 0.17, 0.14, 0.68, 7, 0xc22b26);
    hydB.cyl(0, 0.68, 0, 0.18, 0.06, 0.18, 7, 0xd43830);
    hydB.box(0, 0.45, 0, 0.42, 0.14, 0.14, 0x9c221d);
    addProp(hydB.build(), P.hydrants.map((p) => matrixAt(p.x, CURB_H, p.z, p.yaw)));

    // 3. Street Trash Bins
    const binB = new GeoBuilder();
    binB.box(0, 0, 0, 0.56, 0.88, 0.56, 0x2f5440);
    binB.box(0, 0.88, 0, 0.6, 0.14, 0.6, 0x252a30);
    binB.box(0, 0.72, 0.29, 0.4, 0.16, 0.04, 0x16191d);
    addProp(binB.build(), P.bins.map((p) => matrixAt(p.x, CURB_H, p.z, p.yaw)));

    // 4. Sidewalk & Boardwalk Benches
    const benB = new GeoBuilder();
    benB.box(0, 0.42, 0, 1.85, 0.09, 0.52, 0x8a5c34);
    benB.box(0, 0.68, -0.22, 1.85, 0.34, 0.08, 0x7d512d);
    for (const dx of [-0.75, 0.75]) benB.box(dx, 0, 0, 0.1, 0.45, 0.48, 0x30343c);
    addProp(benB.build(), P.benches.map((p) => matrixAt(p.x, layout.groundY(p.x, p.z), p.z, p.yaw)));

    // 5. Bus Stop Shelters
    const bsB = new GeoBuilder();
    bsB.box(0, 2.38, 0, 3.4, 0.12, 1.5, 0x3b4450); // roof
    bsB.box(0, 2.5, 0.68, 3.45, 0.16, 0.14, 0x2a699c); // transit blue trim
    for (const dx of [-1.55, 1.55]) {
      bsB.box(dx, 0, -0.62, 0.1, 2.4, 0.1, 0x4f5660);
      bsB.box(dx, 0, 0.55, 0.1, 2.4, 0.1, 0x4f5660);
    }
    bsB.box(0, 0.25, -0.62, 3.0, 2.0, 0.06, 0x6b889e); // back glass panel
    bsB.box(0, 0.45, -0.35, 2.2, 0.1, 0.45, 0x855a36); // shelter bench
    addProp(bsB.build(), P.busStops.map((p) => matrixAt(p.x, CURB_H, p.z, p.yaw)));

    // 5b. Distinctive Waterfront Street Set (fish stalls, pharmacy canopy, planters, utility boxes, drain covers, patched asphalt)
    const stallB = new GeoBuilder();
    stallB.box(0, 0.45, 0, 2.8, 0.9, 1.15, 0x855a36); // timber counter
    stallB.box(0, 0.95, 0, 2.5, 0.14, 0.95, 0xd8eff6); // ice tray
    stallB.box(0, 2.32, 0.15, 3.0, 0.14, 1.65, 0x1b6d8a); // coastal awning
    for (const dx of [-1.25, 1.25]) stallB.box(dx, 0.9, -0.45, 0.1, 1.5, 0.1, 0x4f5660);
    addProp(stallB.build(), [
      matrixAt(112.5, CURB_H, 223.2, Math.PI),
      matrixAt(-41.0, CURB_H, 223.2, Math.PI),
    ]);

    const rxB = new GeoBuilder();
    rxB.box(0, 2.65, 0, 4.2, 0.22, 1.4, 0x16a34a); // pharmacy canopy
    rxB.box(0, 3.15, 0.65, 0.22, 0.72, 0.08, 0xf8fafc); // green/white cross vertical
    rxB.box(0, 3.15, 0.65, 0.72, 0.22, 0.08, 0xf8fafc); // cross horizontal
    const hosp = layout.specials?.hospital?.marker;
    if (hosp) addProp(rxB.build(), [matrixAt(hosp.x, CURB_H, hosp.z - 2.0, 0)]);

    const utilB = new GeoBuilder();
    utilB.box(0, 0.55, 0, 0.85, 1.1, 0.52, 0x5c6672);
    utilB.box(0, 0.72, 0.27, 0.62, 0.42, 0.03, 0x3b4450);
    addProp(utilB.build(), [-118, -58, 12, 64, 126].map((x) => matrixAt(x, CURB_H, 200.4, 0)));

    const planB = new GeoBuilder();
    planB.box(0, 0.26, 0, 0.9, 0.52, 0.9, 0xb86f4c);
    planB.box(0, 0.64, 0, 0.72, 0.44, 0.72, 0x3a7a42);
    addProp(planB.build(), [-38, -28, 18, 28, 96, 108].map((x) => matrixAt(x, CURB_H, 200.2, 0)));

    const drainB = new GeoBuilder();
    drainB.box(0, 0.02, 0, 0.72, 0.04, 0.48, 0x2a2f36);
    addProp(drainB.build(), [-140, -90, -35, 23, 75, 118].map((x) => matrixAt(x, 0.02, 216.6, 0)));

    const patchB = new GeoBuilder();
    patchB.box(0, 0.015, 0, 3.4, 0.02, 2.2, 0x1a1d22);
    addProp(patchB.build(), [-120, -68, -14, 48, 92].map((x, idx) => matrixAt(x, 0.015, 209 + (idx % 2) * 2.5, (idx % 3) * 0.12)));

    // Soft contact shading pads under static waterfront shelters & stalls (shared material)
    const aoB = new GeoBuilder();
    aoB.box(0, 0.008, 0, 3.2, 0.012, 1.5, 0x0c0f14);
    addProp(aoB.build(), [
      matrixAt(112.5, CURB_H, 223.2, Math.PI),
      matrixAt(-41.0, CURB_H, 223.2, Math.PI),
      ...P.busStops.slice(0, 6).map((p) => matrixAt(p.x, CURB_H, p.z, p.yaw)),
    ]);

    // 6. Street Signs (post + reflective sign plate)
    const sgB = new GeoBuilder();
    sgB.cyl(0, 0, 0, 0.045, 0.045, 2.55, 5, 0x8c929a);
    sgB.box(0, 2.15, 0.06, 0.62, 0.62, 0.05, 0xd94436);
    addProp(sgB.build(), P.signs.map((p) => matrixAt(p.x, CURB_H, p.z, p.yaw)));

    // 7. Concrete Jersey Barriers (highway & parking)
    const brB = new GeoBuilder();
    brB.taper(0, 0, 0, 3.6, 0.64, 3.6, 0.22, 0.88, 0xb6b8b4);
    brB.box(0, 0.72, 0, 3.62, 0.1, 0.26, 0xdca222);
    addProp(brB.build(), P.barriers.map((p) => matrixAt(p.x, layout.groundY(p.x, p.z), p.z, p.yaw)));

    // 8. Fences (residential wooden picket & industrial chain-link)
    const fnB = new GeoBuilder();
    fnB.box(0, 0.55, 0, 1.0, 0.95, 0.09, 0xd8d0c0);
    fnB.box(-0.46, 0, 0, 0.11, 1.1, 0.11, 0x8f7d66);
    fnB.box(0.46, 0, 0, 0.11, 1.1, 0.11, 0x8f7d66);
    const fMats = [], fCols = [];
    for (const f of P.fences) {
      fMats.push(matrixAt(f.x, CURB_H, f.z, f.yaw, f.len, f.kind === 'chain' ? 1.55 : 0.95, 1));
      fCols.push(f.kind === 'chain' ? 0x7b848e : 0xf0ece0);
    }
    addProp(fnB.build(), fMats, fCols);

    // 9. Industrial Dumpsters
    const dmB = new GeoBuilder();
    dmB.box(0, 0, 0, 2.1, 1.25, 1.45, 0x2f5e42);
    dmB.box(0, 1.25, 0, 2.15, 0.12, 1.5, 0x1c2024);
    addProp(dmB.build(), P.dumpsters.map((p) => matrixAt(p.x, CURB_H, p.z, p.yaw)));

    // 10. Shipping Containers (Industrial yards)
    const ctB = new GeoBuilder();
    ctB.box(0, 0, 0, 2.45, 2.6, 6.0, 0xffffff);
    ctB.box(0, 0.1, 3.01, 2.35, 2.4, 0.05, 0x353940);
    addProp(ctB.build(), P.containers.map((p) => matrixAt(p.x, p.y, p.z, p.yaw)), P.containers.map((p) => p.color));

    // 11. Billboards (steel frames in ctx.D + ads in shared ctx.S Sign Atlas)
    for (const bb of P.billboards) {
      const bw = bb.tall ? 10.5 : 8.4, bh = bb.tall ? 3.8 : 2.9;
      const legH = bb.tall ? 6.2 : 1.8;
      const c = Math.cos(bb.yaw), s = Math.sin(bb.yaw);
      ctx.D.boxR(bb.x, bb.y, bb.z, 0.55, legH, 0.55, bb.yaw, 0x4c525c);
      if (!bb.tall) {
        ctx.D.boxR(bb.x - 2.8 * c, bb.y, bb.z + 2.8 * s, 0.25, legH, 0.25, bb.yaw, 0x4c525c);
        ctx.D.boxR(bb.x + 2.8 * c, bb.y, bb.z - 2.8 * s, 0.25, legH, 0.25, bb.yaw, 0x4c525c);
      }
      ctx.D.boxR(bb.x, bb.y + legH, bb.z, bw + 0.4, bh + 0.35, 0.35, bb.yaw, 0x262a32);
      const nx = Math.sin(bb.yaw), nz = Math.cos(bb.yaw);
      addAtlasQuad(ctx.S, bb.x + nx * 0.21, bb.y + legH + bh / 2 + 0.17, bb.z + nz * 0.21, bw, bh, bb.yaw, bb.signIdx);
    }

    // 12. Overhead Power Lines (single merged LineSegments draw call)
    if (P.powerLines.length) {
      const segs = 5;
      const pts = [];
      for (const [ax, ay, az, bx, by, bz] of P.powerLines) {
        for (let k = 0; k < segs; k++) {
          const t0 = k / segs, t1 = (k + 1) / segs;
          const sag0 = Math.sin(t0 * Math.PI) * 0.65;
          const sag1 = Math.sin(t1 * Math.PI) * 0.65;
          pts.push(
            ax + (bx - ax) * t0, ay + (by - ay) * t0 - sag0, az + (bz - az) * t0,
            ax + (bx - ax) * t1, ay + (by - ay) * t1 - sag1, az + (bz - az) * t1,
          );
        }
      }
      const wGeo = new THREE.BufferGeometry();
      wGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const wires = new THREE.LineSegments(wGeo, M.wire);
      wires.name = 'powerlines';
      this.root.add(wires);
      this.propMeshes.push(wires);
    }
  }

  // ---- moored harbor boats ------------------------------------------------
  _boats() {
    const M = this.assets.mat;
    for (const spec of this.layout.beach.boats || []) {
      const b = new GeoBuilder();
      if (spec.kind === 'cruiser') {
        b.taper(0, -0.15, 0, 2.3, 6.2, 2.6, 7.0, 0.72, spec.color, 0.2);
        b.box(0, 0.42, 0.1, 2.66, 0.18, 6.9, spec.stripe);
        b.taper(0, 0.58, -0.4, 1.9, 3.1, 1.65, 2.3, 1.05, 0xf6f7f9, -0.2);
        b.box(0, 0.82, 0.95, 1.6, 0.52, 0.12, 0x1d354d);
      } else if (spec.kind === 'sailboat') {
        b.taper(0, -0.15, 0, 2.0, 6.5, 2.3, 7.6, 0.68, spec.color, 0.25);
        b.box(0, 0.38, 0.2, 2.34, 0.16, 7.4, spec.stripe);
        b.cyl(0, 0.5, 0.2, 0.08, 0.05, 7.2, 6, 0xc8ccd2); // mast
        b.box(0, 1.7, -1.1, 0.08, 0.08, 2.7, 0xc8ccd2); // boom
        // Furled / raised triangular sail
        b.tri([0.04, 1.8, 0.2], [0.04, 1.8, -2.35], [0.04, 7.4, 0.2], 0xf4f2eb);
        b.tri([-0.04, 1.8, -2.35], [-0.04, 1.8, 0.2], [-0.04, 7.4, 0.2], 0xebe8de);
      } else {
        // Fishing skiff
        b.taper(0, -0.12, 0, 1.65, 4.3, 1.9, 4.9, 0.58, spec.color, 0.15);
        b.box(0, 0.36, 0.1, 1.94, 0.14, 4.8, spec.stripe);
        b.box(0, 0.45, -0.5, 0.75, 0.75, 0.75, 0xf2f2f2); // center console
        b.box(0, 0.18, -2.5, 0.35, 0.55, 0.42, 0x2b3038); // outboard motor
      }
      const mesh = new THREE.Mesh(b.build(), M.vertex);
      mesh.position.set(spec.x, 0.08, spec.z);
      mesh.rotation.y = spec.yaw;
      this.root.add(mesh);
      this.boats.push({ mesh, x: spec.x, z: spec.z, yaw: spec.yaw, phase: hash2(spec.x, spec.z) * 6.28 });
    }
  }

  // ---- distant coastal hills & background skyline -------------------------
  _horizon() {
    const M = this.assets.mat;
    const H = new GeoBuilder();
    // Rolling coastal ridge ring encircling West, North, and East (opening to South ocean)
    const segs = 56;
    const rIn = 1010, rMid = 1080, rOut = 1160;
    const ridgeY = (ang) => {
      const sz = Math.sin(ang); // +1 = South (ocean)
      const mask = THREE.MathUtils.clamp((0.26 - sz) / 0.38, 0, 1);
      if (mask <= 0) return 0;
      const n = Math.sin(ang * 3.0 + 0.7) * 0.45 + Math.sin(ang * 7.0 - 1.2) * 0.3 + Math.cos(ang * 13.0 + 0.4) * 0.25;
      return (24 + Math.max(0, n + 0.55) * 58) * mask;
    };
    const colBase = 0x5c7556, colRidge = 0x6f826c, colFar = 0x7c8f88;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const h0 = ridgeY(a0), h1 = ridgeY(a1);
      if (h0 < 0.5 && h1 < 0.5) continue;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const p00 = [c0 * rIn, -0.5, s0 * rIn], p10 = [c1 * rIn, -0.5, s1 * rIn];
      const p01 = [c0 * rMid, h0, s0 * rMid], p11 = [c1 * rMid, h1, s1 * rMid];
      const p02 = [c0 * rOut, -0.5, s0 * rOut], p12 = [c1 * rOut, -0.5, s1 * rOut];
      H.quad(p00, p10, p11, p01, h0 > 48 ? colRidge : colBase);
      H.quad(p01, p11, p12, p02, colFar);
    }
    // Closer foothills are outside the play boundary, visible over the parkway.
    for (let i=0; i<25; i++) {
      const k=hash2(i,9), r=65+75*k, h=26+56*hash2(i,21);
      for(const side of [-1,1]) {
        H.cyl(side*(702+r),-2,179-i*40,r,r*.16,h,9,side===1?colRidge:colBase);
      }
      H.cyl(-735+i*61,-2,-712-r,r,r*.26,h*1.34,10,colRidge);
    }
    // Distant offshore headland silhouette on far SW horizon
    H.cyl(-420, -2, 540, 115, 24, 34, 9, 0x697d7e);
    H.cyl(460, -2, 560, 125, 20, 28, 9, 0x697d7e);
    this._mesh(H, M.vertexFlat, 'horizonHills', {});

    // Distant metropolitan skyline silhouettes north & west of the playable city
    const S = new GeoBuilder();
    const cols = [0x7d8a98, 0x8996a4, 0x72808e, 0x919ca8];
    for (let k = 0; k < 28; k++) {
      const ang = -Math.PI * 0.92 + (k / 27) * Math.PI * 0.84; // NW -> N -> NE arc
      const r = 1025 + hash2(k, 1.3) * 65;
      const x = Math.cos(ang) * r, z = Math.sin(ang) * r;
      const w = 16 + hash2(k, 2.7) * 22;
      const d = 14 + hash2(k, 4.1) * 18;
      const h = 22 + hash2(k, 5.9) * 68;
      S.box(x, -1, z, w, h, d, cols[k % cols.length]);
    }
    this._mesh(S, M.vertex, 'distantSkyline', {});
  }

  // ---- traffic lights -----------------------------------------------------
  _trafficLights() {
    const { layout, assets } = this;
    const D = new GeoBuilder();
    const heads = [];
    for (const node of layout.nodes) {
      for (let d = 0; d < 4; d++) {
        if (!layout.neighbor(node, (d + 2) % 4)) continue;
        const [dx, dz] = DIRS[d];
        const [rx, rz] = rightOf(d);
        const half = layout.halfLen(node, d);
        const perp = d % 2 === 0 ? node.hz : node.hx;
        const px = node.x - dx * (half + 0.6) + rx * (perp + 0.7);
        const pz = node.z - dz * (half + 0.6) + rz * (perp + 0.7);
        const yaw = Math.atan2(dx, dz);
        D.cyl(px, 0, pz, 0.14, 0.1, 5.3, 6, 0x3b4048);
        D.boxR(px, 4.55, pz, 0.48, 1.48, 0.42, yaw, 0x20242a);
        // Visor hoods over each lamp
        for (const vy of [4.22, 4.72, 5.22]) {
          D.boxR(px - dx * 0.24, vy, pz - dz * 0.24, 0.4, 0.06, 0.2, yaw, 0x16191e);
        }
        this.physics.addStaticBox(px, 2.6, pz, 0.12, 2.6, 0.12, null, true);
        const lx = px - dx * 0.25, lz = pz - dz * 0.25;
        heads.push({ node, axis: d % 2, x: lx, z: lz });
      }
    }
    this._mesh(D, assets.mat.vertex, 'tlpoles', { cast: false });
    const geo = new THREE.SphereGeometry(0.16, 8, 6);
    const mk = (mat, y) => {
      const m = new THREE.InstancedMesh(geo, mat, heads.length);
      heads.forEach((h, k) => m.setMatrixAt(k, matrixAt(h.x, y, h.z, 0)));
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
      this.root.add(m);
      return m;
    };
    this.headLamps = [mk(assets.mat.green, 4.05), mk(assets.mat.yellow, 4.55), mk(assets.mat.red, 5.05)];
    this.trafficHeads = heads;
    this._headY = [4.05, 4.55, 5.05];
    this._headState = new Int8Array(heads.length).fill(-1);
    this._tlGeo = geo;
  }

  // ---- small pool of real streetlight PointLights (Medium / High) ---------
  _initLightPool() {
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffcc84, 0, 26, 2);
      l.visible = false;
      this.scene.add(l);
      this.streetLights.push(l);
    }
  }

  _updateLightPool(camPos) {
    const maxL = this._streetLightLimit;
    const lampF = this.game.env?.lampF || 0;
    if (lampF < 0.05 || !maxL) {
      for (let i = 0; i < maxL; i++) this.streetLights[i].intensity = 0;
      return;
    }
    // Find nearest maxL lamps without sorting the whole array (small fixed top-K scan)
    const lamps = this.layout.lamps;
    const best = this._bestLamps;
    const bestD = this._bestLampD;
    for (let i = 0; i < maxL; i++) { best[i] = null; bestD[i] = 55 * 55; }
    for (let i = 0; i < lamps.length; i++) {
      const lm = lamps[i];
      const dx = lm.x - camPos.x, dz = lm.z - camPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= bestD[maxL - 1]) continue;
      let k = maxL - 1;
      while (k > 0 && d2 < bestD[k - 1]) { bestD[k] = bestD[k - 1]; best[k] = best[k - 1]; k--; }
      bestD[k] = d2;
      best[k] = lm;
    }
    const inten = lampF * 18;
    for (let i = 0; i < maxL; i++) {
      const l = this.streetLights[i];
      const lm = best[i];
      if (lm) {
        const y = (lm.highway ? 8.4 : 6.7);
        l.position.set(lm.x + lm.dx * 1.7, y, lm.z + lm.dz * 1.7);
        l.intensity = inten * (1 - Math.sqrt(bestD[i]) / 60);
      } else {
        l.intensity = 0;
      }
    }
  }

  _updateGrass(focus) {
    if (!this.grassMesh) return;
    const q = settings.get('quality');
    const limit = q === 'high' ? 360 : q === 'medium' ? 200 : 0;
    if (limit === 0) {
      this.grassMesh.visible = false;
      return;
    }
    this.grassMesh.visible = true;
    const step = 2.6;
    const cx = Math.floor(focus.x / step), cz = Math.floor(focus.z / step);
    if (cx === this._grassCellX && cz === this._grassCellZ) return;
    this._grassCellX = cx;
    this._grassCellZ = cz;
    const rad = q === 'high' ? 10 : 8;
    let n = 0;
    const layout = this.layout;
    for (let gz = cz - rad; gz <= cz + rad && n < limit; gz++) {
      for (let gx = cx - rad; gx <= cx + rad && n < limit; gx++) {
        if ((gx - cx) * (gx - cx) + (gz - cz) * (gz - cz) > rad * rad) continue;
        const jx = (hash2(gx, gz) - 0.5) * step * 0.85;
        const jz = (hash2(gz + 17, gx - 9) - 0.5) * step * 0.85;
        const wx = gx * step + jx, wz = gz * step + jz;
        if (!layout.isGrass(wx, wz)) continue;
        const sc = 0.72 + hash2(gx * 3, gz * 5) * 0.65;
        const gy = layout.groundY(wx, wz);
        _o.position.set(wx, gy, wz);
        _o.rotation.set(0, hash2(gz, gx) * Math.PI * 2, 0);
        _o.scale.set(sc, sc, sc);
        _o.updateMatrix();
        this.grassMesh.setMatrixAt(n++, _o.matrix);
      }
    }
    this.grassMesh.count = n;
    this.grassMesh.instanceMatrix.needsUpdate = true;
  }

  _flush(ctx) {
    const M = this.assets.mat;
    this._mesh(ctx.A, M.road, 'lots', { receive: true });
    this._mesh(ctx.G, M.grass, 'lawns', { receive: true });
    this._mesh(ctx.P, M.paint, 'paint', {});
    this._mesh(ctx.W, M.wood, 'wood', { receive: true });
    this._mesh(ctx.D, M.vertex, 'specials', { cast: true, receive: true });
    this._mesh(ctx.S, M.signAtlas, 'signAtlas', {});
    this.neonMesh = this._mesh(ctx.N, M.neon, 'neon', {});
    if (this.neonMesh) this.neonMesh.visible = false;

    // Landmark signs
    for (const s of ctx.signs) {
      let tex = this.signTextures.get(s.text + s.bg);
      if (!tex) {
        tex = makeSignTexture(s.text, s.bg, s.fg, 256, Math.round(256 * (s.h / s.w)) || 64, s.accent);
        this.signTextures.set(s.text + s.bg, tex);
      }
      const m = new THREE.Mesh(this.assets.geo.quad, new THREE.MeshBasicMaterial({ map: tex }));
      m.scale.set(s.w, s.h, 1);
      m.position.set(s.x, s.y, s.z);
      m.rotation.y = s.yaw;
      this.root.add(m);
    }
  }

  _colliders() {
    for (const c of this.layout.colliders) this.physics.addStaticBox(c.x, c.y, c.z, c.hx, c.hy, c.hz, null, true);
  }

  /** Toggle shadows, street clutter, foliage shadows, and real lights by quality tier. */
  applyQuality() {
    const sh = settings.get('shadows');
    const showProps = settings.preset.props !== false;
    const quality = settings.get('quality');
    this._streetLightLimit = quality === 'high' ? 6 : quality === 'medium' ? 4 : 0;
    // Keep the renderer's light count stable through day/night changes and sparse districts.
    for (let i = 0; i < this.streetLights.length; i++) {
      const light = this.streetLights[i];
      light.visible = i < this._streetLightLimit;
      if (!light.visible) light.intensity = 0;
    }
    for (const m of this.casters) m.castShadow = sh >= 1024;
    for (const m of this.receivers) m.receiveShadow = sh > 0;
    for (const m of this.treeMeshes) m.castShadow = sh >= 2048;
    for (const m of this.palmMeshes) m.castShadow = sh >= 2048;
    for (const m of this.propMeshes) m.visible = showProps;
    this._grassCellX = 1e9; // force refresh on quality change
    this._lightUpdateT = 99;
  }

  _updateChunks(camPos, drawDist, detailDist, vel = null) {
    const spd = vel ? Math.hypot(vel.x || 0, vel.z || 0) : 0;
    const heightBoost = Math.max(0, Math.min(35, ((camPos.y || 0) - 4) * 0.5));
    const speedPrefetch = Math.max(0, Math.min(55, spd * 1.4)) + heightBoost;
    const dirX = spd > 1 ? (vel.x || 0) / spd : 0;
    const dirZ = spd > 1 ? (vel.z || 0) / spd : 0;

    const facadeDist2 = (drawDist + speedPrefetch * 0.5) ** 2 + 1800;
    const facadeRelease2 = (Math.sqrt(facadeDist2) + CHUNK_RELEASE_MARGIN) ** 2;
    const detailBase2 = detailDist * detailDist;
    const detailPrefetch2 = (detailDist + speedPrefetch) ** 2;
    const detailExit2 = (detailDist + speedPrefetch + DETAIL_LOD_HYSTERESIS) ** 2;
    const detailRelease2 = (detailDist + speedPrefetch + CHUNK_RELEASE_MARGIN) ** 2;
    let releaseBudget = MAX_CHUNK_RELEASES_PER_FRAME;
    // Facades stay available. Only schedule high-detail meshes for upload.
    const pending = this._pendingDetails ??= [];
    pending.length = 0;
    for (const c of this.chunks) {
      const dx = c.x - camPos.x, dz = c.z - camPos.z;
      const d2 = dx * dx + dz * dz;
      const ahead = spd > 1 && (dx * dirX + dz * dirZ) > 0;
      const targetDetail2 = ahead ? detailPrefetch2 : detailBase2;

      c.group.visible = d2 < facadeDist2;
      if (c.bld && c.group.visible) c.facadeRetained = true;
      if (c.dec) {
        const want = c.group.visible && d2 < (c.detailRetained && c.dec.visible ? detailExit2 : targetDetail2);
        c.dec.visible = want && c.detailRetained;
        if (want && !c.detailRetained) {
          c.priority = d2 * (ahead ? .68 : 1);
          pending.push(c);
        }
      }
      // Release GPU buffers for far chunks. The retained attributes upload again on re-entry.
      if (releaseBudget && c.detailRetained && !c.dec.visible && d2 > detailRelease2) {
        c.dec.geometry.dispose();
        // Building atlases belong to Assets. Only release exclusive chunk maps.
        for (const texture of c.detailTextures || []) {
          if (texture.userData?.owner === c) texture.dispose();
        }
        c.detailRetained = false;
        releaseBudget--;
      }
      if (releaseBudget && c.facadeRetained && !c.group.visible && d2 > facadeRelease2) {
        c.bld.geometry.dispose();
        c.facadeRetained = false;
        releaseBudget--;
      }
    }
    pending.sort((a,b)=>a.priority-b.priority);
    const budget = this.game?.input?.touch ? 2 : 4;
    for(let i=0;i<Math.min(budget,pending.length);i++){
      const c = pending[i];
      c.detailRetained = c.dec.visible = true;
    }
  }

  /** Update distance LOD, ambient animation, active streetlights and grass. */
  update(dt, camPos, time) {
    this.dives.update(this.game,dt,camPos,time);
    this.landmarks.update(dt, camPos);
    this.club.update(dt,camPos,time);
    const q = settings.get('quality');
    const detailDist = q === 'high' ? 210 : q === 'medium' ? 135 : 80;
    const pv = this.game?.player?.inVehicle;
    const trip = this.game?.excursions;
    const vel = trip?.active && !trip.indoor
      ? {x:Math.sin(trip.yaw)*trip.speed,z:Math.cos(trip.yaw)*trip.speed} : pv ? {x:pv.vx,z:pv.vz} : null;
    this._updateChunks(camPos, settings.get('drawDistance') + 70, detailDist, vel);

    // Shared world shader uniforms (wind sway, water scrolling, rain wetness, puddles)
    const U = this.assets.uniforms;
    const env = this.game.env;
    U.uTime.value = time;
    if (env) {
      U.uWind.value = 0.8 + env.rainF * 1.4 + (env.stormF || 0) * 1.2;
      U.uLampF.value = env.lampF;
      U.uRainF.value = env.rainF;
      U.uWetF.value = env.wetF ?? env.rainF;
      if (this.scene.fog) U.uSkyCol.value.copy(this.scene.fog.color);
      this.assets.mat.signAtlas.emissiveIntensity = 0.14 + env.lampF * 0.72;
      if (this.neonMesh) {
        const showNeon = env.lampF > 0.12;
        this.neonMesh.visible = showNeon;
        if (showNeon) this.assets.mat.neon.color.setScalar(0.55 + env.lampF * 1.45);
      }
      if (this.lampConeMesh) {
        const darkF = 1 - env.dayF * 0.85;
        const coneAlpha = env.lampF * darkF * (0.34 + (env.fogF || 0) * 0.16 + env.rainF * 0.16);
        const showCone = coneAlpha > 0.03 && q !== 'low';
        this.lampConeMesh.visible = showCone;
        if (showCone) {
          this.assets.mat.lampCone.uniforms.uOpacity.value = THREE.MathUtils.clamp(coneAlpha, 0, 0.52);
        }
      }
    }

    // Gentle boat bobbing on ocean waves (only when near waterfront)
    if (camPos.z > 100) {
      for (const b of this.boats) {
        const ph = time * 1.45 + b.phase;
        b.mesh.position.y = 0.08 + Math.sin(ph) * 0.09;
        b.mesh.rotation.x = Math.cos(ph * 0.85) * 0.032;
        b.mesh.rotation.z = Math.sin(ph * 1.1) * 0.04;
      }
    }

    // Real streetlight pool (throttled ~5 Hz)
    this._lightUpdateT += dt;
    if (this._lightUpdateT > 0.18) {
      this._lightUpdateT = 0;
      this._updateLightPool(camPos);
    }

    // Near-player grass tufts
    const focus = this.game.state === 'menu' ? camPos : this.game.player;
    this._updateGrass(focus);

    // Traffic lights
    const hs = this.trafficHeads;
    let lampsChanged = false;
    for (let k = 0; k < hs.length; k++) {
      const h = hs[k];
      const st = this.layout.lightState(h.node, h.axis, time);
      if (st === this._headState[k]) continue;
      this._headState[k] = st;
      lampsChanged = true;
      for (let l = 0; l < 3; l++) {
        this.headLamps[l].setMatrixAt(k, l === st ? _lampM.makeTranslation(h.x, this._headY[l], h.z) : _zeroM);
      }
    }
    if (lampsChanged) for (const lamps of this.headLamps) lamps.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.dives.disposed = true;
    for (const l of this.streetLights) l.removeFromParent();
    const shared = new Set([
      ...Object.values(this.assets.mat), ...Object.values(this.assets.geo), ...Object.values(this.assets.tex), ...this.signTextures.values(),
    ]);
    disposeObject(this.root, shared);
    for (const t of this.signTextures.values()) t.dispose();
    this.signTextures.clear();
  }
}
