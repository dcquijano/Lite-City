import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder.js';
import { DIRS, PITCH, ROAD_W, roadWX } from '../world/CityLayout.js';
import { DISPATCH } from './Dispatch.js';
import { dist2 } from '../utils/math.js';

export const BLOCK_MIN = 115; // metres ahead of the player
export const BLOCK_MAX = 210;
export const STRIP_OFFSET = 18; // spike strip sits this far in front of a roadblock
export const STRIP_DEPTH = 1.3; // metres a car must cross to be caught
const RETIRE_DISTANCE = 270;
const SPAWN_GAP = 4.5; // seconds between placing barricades
const FLASH = 0.14;

const PAINT = {
  police: { body: 0x1a2744, door: 0xe9eef5, barrier: 0xcfd3d6, cone: 0xff7a1a },
  army: { body: 0x4a5738, door: 0x353f27, barrier: 0xb7a37a, cone: 0xd9c27a },
};

/** World position of a point given in a barricade's local frame (+z points away from the player). */
export function toWorld(block, lx, lz) {
  const s = Math.sin(block.yaw), c = Math.cos(block.yaw);
  return { x: block.x + lx * c + lz * s, z: block.z - lx * s + lz * c };
}

/** Local frame of a world point: `across` the road and `along` it (negative on the player's side). */
export function toLocal(block, x, z) {
  const dx = x - block.x, dz = z - block.z;
  const s = Math.sin(block.yaw), c = Math.cos(block.yaw);
  return { across: dx * c - dz * s, along: dx * s + dz * c };
}

/**
 * Picks a street segment ahead of the player where a barricade can span the whole road.
 * Pure geometry, so it is testable without a scene: `ok(x, z)` vetoes unsuitable spots.
 */
export function planBarricade(layout, player, heading, { min = BLOCK_MIN, max = BLOCK_MAX, taken = [], ok = () => true } = {}) {
  const hl = Math.hypot(heading.x, heading.z) || 1;
  const hx = heading.x / hl, hz = heading.z / hl;
  let best = null;
  const reach = max + PITCH;
  for (const n of layout.nodes) {
    if (Math.abs(n.x - player.x) > reach || Math.abs(n.z - player.z) > reach) continue;
    for (let d = 0; d < 2; d++) { // +x and +z cover each street once
      const m = layout.neighbor(n, d);
      if (!m) continue;
      const mx = (n.x + m.x) / 2, mz = (n.z + m.z) / 2;
      const dist = Math.hypot(mx - player.x, mz - player.z);
      if (dist < min || dist > max) continue;
      const ux = (mx - player.x) / dist, uz = (mz - player.z) / dist;
      const ahead = ux * hx + uz * hz;
      if (ahead < 0.3) continue;
      const align = Math.abs(DIRS[d][0] * hx + DIRS[d][1] * hz);
      if (align < 0.4) continue;
      if (taken.some(t => dist2(t.x, t.z, mx, mz) < 70 * 70)) continue;
      if (layout.waterDepthAt(mx, mz) > 0 || !layout.onRoad(mx, mz) || !ok(mx, mz)) continue;
      const score = ahead + align * 0.8 - Math.abs(dist - 150) / 220;
      if (best && score <= best.score) continue;
      // The front of the barricade faces whichever end of the street the player is nearer.
      const side = Math.sign((player.x - mx) * DIRS[d][0] + (player.z - mz) * DIRS[d][1]) || 1;
      const fx = DIRS[d][0] * side, fz = DIRS[d][1] * side;
      const sx = mx + fx * STRIP_OFFSET, sz = mz + fz * STRIP_OFFSET;
      if (layout.waterDepthAt(sx, sz) > 0) continue;
      best = {
        x: mx, z: mz, yaw: Math.atan2(-fx, -fz), score, dist,
        width: d % 2 === 0 ? ROAD_W : roadWX(n.i),
      };
    }
  }
  return best;
}

function cruiser(b, x, z, tilt, len, paint) {
  b.boxR(x, 0.28, z, len, 0.62, 1.9, tilt, paint.body);
  b.boxR(x, 0.9, z, len * 0.52, 0.5, 1.7, tilt, paint.body);
  b.boxR(x, 0.34, z, len * 0.42, 0.34, 1.93, tilt, paint.door);
}

function barrier(b, x, z, len, paint) {
  b.box(x, 0, z, len, 0.9, 0.62, paint.barrier);
  b.box(x, 0.9, z, len * 0.7, 0.14, 0.34, paint.barrier);
}

function cone(b, x, z, paint) {
  b.taper(x, 0, z, 0.36, 0.36, 0.12, 0.12, 0.7, paint.cone);
  b.box(x, 0.3, z, 0.24, 0.1, 0.24, 0xf2f2f2);
}

function strip(width) {
  const b = new GeoBuilder();
  b.box(0, 0, 0, width, 0.05, STRIP_DEPTH * 0.78, 0x1b1e23);
  const step = 0.3;
  for (let x = -width / 2 + step / 2; x < width / 2; x += step) {
    b.tri([x - 0.1, 0.05, -0.3], [x + 0.1, 0.05, -0.3], [x, 0.24, -0.3], 0xc4ccd6);
    b.tri([x + 0.1, 0.05, 0.3], [x - 0.1, 0.05, 0.3], [x, 0.24, 0.3], 0xc4ccd6);
    b.tri([x - 0.1, 0.05, -0.3], [x, 0.24, 0], [x - 0.1, 0.05, 0.3], 0xaeb7c3);
    b.tri([x + 0.1, 0.05, 0.3], [x, 0.24, 0], [x + 0.1, 0.05, -0.3], 0xaeb7c3);
  }
  return b;
}

/** Roadblocks and army checkpoints that wait ahead of the player, with a spike strip in front. */
export class RoadblockManager {
  constructor(game, police) {
    this.game = game;
    this.police = police;
    this.blocks = [];
    this.cooldown = 0;
    this.flash = 0;
    this.heading = { x: 0, z: -1 };
    this._last = null;
  }

  count(kind) {
    return this.blocks.filter(b => b.kind === kind).length;
  }

  /** Heading from recent motion, falling back to where the player faces. */
  trackHeading(dt) {
    const p = this.game.player;
    const last = this._last;
    this._last = { x: p.x, z: p.z };
    if (last && dt > 0) {
      const vx = (p.x - last.x) / dt, vz = (p.z - last.z) / dt;
      if (vx * vx + vz * vz > 2.5 * 2.5) {
        const l = Math.hypot(vx, vz);
        this.heading.x += (vx / l - this.heading.x) * 0.2;
        this.heading.z += (vz / l - this.heading.z) * 0.2;
        return;
      }
    }
    if (last && Math.hypot(this.heading.x, this.heading.z) < 0.01) {
      const yaw = p.inVehicle ? p.inVehicle.yaw : p.yaw || 0;
      this.heading.x = Math.sin(yaw); this.heading.z = Math.cos(yaw);
    }
  }

  update(dt) {
    const g = this.game, stars = this.police.wanted;
    const tier = DISPATCH[stars];
    this.trackHeading(dt);
    this.cooldown -= dt;
    this.flash = (this.flash + dt) % (FLASH * 2);

    for (const block of [...this.blocks]) {
      block.age += dt;
      if (this.shouldRetire(block, stars)) this.remove(block);
    }

    if (stars > 0 && this.cooldown <= 0 && g.player.alive) {
      const kind = this.count('checkpoint') < tier.checkpoints ? 'checkpoint'
        : this.count('roadblock') < tier.roadblocks ? 'roadblock' : null;
      if (kind) {
        this.cooldown = SPAWN_GAP;
        const plan = planBarricade(g.layout, g.player, this.heading, {
          taken: this.blocks, ok: (x, z) => !this.police.inView(x, z),
        });
        if (plan) this.build(kind, plan);
      }
    }

    for (const block of this.blocks) this.animate(block);
    this.catchTires();
  }

  shouldRetire(block, stars) {
    const tier = DISPATCH[stars];
    const p = this.game.player;
    const d = Math.hypot(block.x - p.x, block.z - p.z);
    if (stars === 0) return !this.police.inView(block.x, block.z) || d > 90;
    const wanted = block.kind === 'checkpoint' ? tier.checkpoints : tier.roadblocks;
    const same = this.blocks.filter(b => b.kind === block.kind);
    const surplus = same.indexOf(block) >= wanted;
    const behind = ((block.x - p.x) * this.heading.x + (block.z - p.z) * this.heading.z) < -d * 0.25;
    if (this.police.inView(block.x, block.z) && d < RETIRE_DISTANCE) return false;
    return surplus || d > RETIRE_DISTANCE || (behind && d > 90) || (block.age > 90 && d > 140);
  }

  build(kind, plan) {
    const g = this.game;
    const paint = kind === 'checkpoint' ? PAINT.army : PAINT.police;
    const W = plan.width;
    const n = Math.ceil(W / 4.8);
    const slot = W / n;
    const block = {
      kind, x: plan.x, z: plan.z, yaw: plan.yaw, width: W, age: 0, cops: [], colliders: [],
      group: new THREE.Group(), lamps: [],
    };
    const b = new GeoBuilder();
    const bodies = [];
    for (let k = 0; k < n; k++) {
      const cx = -W / 2 + slot * (k + 0.5);
      const car = kind === 'roadblock' && k % 2 === 0;
      if (car) {
        cruiser(b, cx, 0, (k % 4 === 0 ? 0.1 : -0.1), slot - 0.5, paint);
        bodies.push({ cx, hx: slot / 2 * 0.97, hz: 0.98, hy: 0.78, lamp: true });
      } else {
        barrier(b, cx, 0, slot - 0.12, paint);
        bodies.push({ cx, hx: slot / 2 * 0.97, hz: 0.34, hy: 0.55 });
      }
    }
    for (const x of [-W * 0.3, W * 0.3, -W * 0.12, W * 0.12]) cone(b, x, -3.1, paint);
    if (kind === 'checkpoint') {
      // Sandbag nests, tank traps and a canopy behind the line.
      for (const s of [-1, 1]) {
        b.box(s * W * 0.26, 0, 3.4, 3.6, 0.8, 1.1, 0xa8946a);
        b.box(s * W * 0.26, 0.8, 3.4, 2.6, 0.45, 0.9, 0xa8946a);
      }
      b.box(0, 2.4, 4.8, W * 0.55, 0.14, 3.2, paint.door);
      for (const x of [-W * 0.26, W * 0.26]) b.box(x, 0, 6.1, 0.14, 2.4, 0.14, 0x30382a);
      for (const x of [-W * 0.4, 0, W * 0.4]) {
        b.boxR(x, 0.05, -4.6, 0.12, 1.2, 0.12, 0.4, 0x303436);
        b.boxR(x, 0.05, -4.6, 1.5, 0.12, 0.12, 0.4, 0x303436);
        b.boxR(x, 0.05, -4.6, 0.12, 0.12, 1.5, 0.4, 0x303436);
      }
    }
    block.mesh = new THREE.Mesh(b.build(), g.assets.mat.vertex);
    block.group.add(block.mesh);

    // Light bars flash red and blue (or amber at a checkpoint), one half of each bar at a time.
    const checkpoint = kind === 'checkpoint';
    const lamps = bodies.filter(x => x.lamp).map(x => x.cx);
    if (checkpoint) lamps.push(-W * 0.35, W * 0.35);
    if (lamps.length) {
      const colors = checkpoint ? [0xffb020, 0xff8a00] : [0xff2a2a, 0x2a6bff];
      block.lamps = colors.map((color, half) => {
        const lg = new GeoBuilder();
        for (const cx of lamps) lg.box(cx + (half ? 0.34 : -0.34), checkpoint ? 2.7 : 1.4, checkpoint ? 4.8 : 0, 0.6, 0.14, 0.3, 0xffffff);
        const m = new THREE.Mesh(lg.build(), new THREE.MeshBasicMaterial({ color, toneMapped: false, fog: false }));
        m.visible = false;
        block.group.add(m);
        return m;
      });
    }

    if (kind === 'roadblock') {
      const sb = strip(W);
      block.strip = new THREE.Mesh(sb.build(), g.assets.mat.vertex);
      block.strip.position.set(0, 0.03, -STRIP_OFFSET);
      block.group.add(block.strip);
    }

    block.group.position.set(block.x, g.layout.groundY?.(block.x, block.z) ?? 0, block.z);
    block.group.rotation.y = block.yaw;
    g.scene.add(block.group);

    for (const body of bodies) {
      const at = toWorld(block, body.cx, 0);
      block.colliders.push(g.physics.addStaticBoxR(at.x, body.hy, at.z, body.hx, body.hy, body.hz, block.yaw));
    }

    // Officers wait behind the line and only break formation to fight.
    const unit = kind === 'checkpoint' ? 'army' : DISPATCH[this.police.wanted].unit === 'police' ? 'police' : 'swat';
    const crew = kind === 'checkpoint' ? 4 : 2;
    for (let i = 0; i < crew; i++) {
      const lx = (i - (crew - 1) / 2) * (W * (kind === 'checkpoint' ? 0.22 : 0.3));
      const at = toWorld(block, lx, kind === 'checkpoint' ? 2.4 : 2.1);
      const cop = this.police.spawnCopAt(at.x, at.z, unit);
      if (!cop) continue;
      cop.post = { x: at.x, z: at.z };
      cop.yaw = block.yaw + Math.PI;
      block.cops.push(cop);
    }
    this.blocks.push(block);
    g.hud?.toast(kind === 'checkpoint' ? 'Army checkpoint ahead' : 'Police roadblock ahead', 'warn', 2200);
    return block;
  }

  animate(block) {
    const on = this.flash < FLASH;
    if (block.lamps[0]) block.lamps[0].visible = on;
    if (block.lamps[1]) block.lamps[1].visible = !on;
  }

  /** Shreds the tires of anything that rolls across a spike strip. */
  catchTires() {
    const g = this.game;
    for (const block of this.blocks) {
      if (block.kind !== 'roadblock') continue;
      for (const v of g.vehicles.list) {
        if (!v.active || v.wrecked || v.driver === 'cop' || v.driver === 'medic' || v.type.tracked || Math.abs(v.speed) < 1) continue;
        const at = toLocal(block, v.x, v.z);
        const reach = STRIP_DEPTH + (v.half?.[2] ?? 1.5) * 0.35;
        if (Math.abs(at.across) > block.width / 2 || Math.abs(at.along + STRIP_OFFSET) > reach) continue;
        if (v.upgrades?.tires >= 1 && v.driver === 'player' && g.time - (v._stripNoteAt ?? -99) > 3) {
          v._stripNoteAt = g.time;
          g.fx?.sparks(v.x, 0.25, v.z, 6, 0x9fd8ff);
          g.hud?.toast('Run-flat tires shrugged off the spike strip', 'good', 2000);
          continue;
        }
        if (v.puncture(2) && v.driver === 'player') {
          g.hud?.toast('Tires shredded · you are losing speed', 'warn', 2400);
          g.cam?.addShake?.(0.25);
        }
      }
    }
  }

  remove(block) {
    const g = this.game;
    const i = this.blocks.indexOf(block);
    if (i >= 0) this.blocks.splice(i, 1);
    for (const col of block.colliders) g.physics.removeStaticBox(col);
    block.colliders.length = 0;
    for (const cop of block.cops) cop.post = null; // survivors join the pursuit
    block.cops.length = 0;
    g.scene.remove(block.group);
    block.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o.material !== g.assets.mat.vertex) o.material.dispose();
    });
  }

  reset() {
    for (const block of [...this.blocks]) this.remove(block);
    this.cooldown = 0;
    this._last = null;
    this.heading.x = 0; this.heading.z = -1;
  }

  /** Minimap markers. */
  get blips() {
    return this.blocks.map(b => ({ x: b.x, z: b.z, label: b.kind === 'checkpoint' ? 'Army checkpoint' : 'Roadblock', icon: '▲' }));
  }
}
