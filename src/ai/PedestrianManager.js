import { Pedestrian } from './Pedestrian.js';
import { settings } from '../core/Settings.js';
import { clamp, dist2, rand, pick } from '../utils/math.js';
import { CityLayout } from '../world/CityLayout.js';
import * as THREE from 'three';

const POOL = 72;
const SPAWN_MIN = 45, SPAWN_MAX = 105, DESPAWN = 135;
const _tmp = {};
const _frustum = new THREE.Frustum();
const _pv = new THREE.Matrix4();
const _sph = new THREE.Sphere();
const _crossPoint = {};

/** Civilian pedestrians: sidewalk walking, crossing with lights, reactions. */
export class PedestrianManager {
  constructor(game) {
    this.game = game;
    this.pool = [];
    this.maintainT = 0;
    this.thinkT = 0;
  }

  init() {
    for (let i = 0; i < POOL; i++) {
      const p = new Pedestrian(this.game, 'civ');
      p.brave = Math.random() < 0.2;
      this.pool.push(p);
    }
  }

  get active() {
    return this.pool.filter((p) => p.active);
  }
  get targetCount() {
    return Math.min(POOL, Math.round((settings.get('quality') === 'high' ? 42 : 30) * settings.get('pedDensity') * settings.preset.maxPeds));
  }

  placeOnRing(p, ring, s, dir) {
    const lay = this.game.layout;
    p.ring = ring; p.s = s; p.dir = dir; p.lastCorner = -1;
    lay.ringPoint(ring, s, _tmp);
    p.x = _tmp.x; p.z = _tmp.z;
    p.state = 'walk';
    p.cross = null;
    p.walkPace = Math.random() < .14 ? rand(3.7,4.2) : rand(1.18, 1.82);
    p.friendly = Math.random() < .4;
    p.speed = p.walkPace;
    p.yaw = Math.atan2(_tmp.dx * dir, _tmp.dz * dir);
  }

  inView(x, z) {
    const cam = this.game.camera;
    _pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    _sph.center.set(x, 1, z);
    _sph.radius = 2;
    return _frustum.intersectsSphere(_sph);
  }

  trySpawn(initial = false) {
    const g = this.game, lay = g.layout;
    const free = this.pool.find((p) => !p.active);
    if (!free) return false;
    const px = g.player.x, pz = g.player.z;
    const nearby = lay.rings.filter(r => r.x1 >= px - SPAWN_MAX && r.x0 <= px + SPAWN_MAX
      && r.z1 >= pz - SPAWN_MAX && r.z0 <= pz + SPAWN_MAX);
    if (!nearby.length) return false;
    const minD = initial ? 14 : SPAWN_MIN;
    for (let tries = 0; tries < 12; tries++) {
      const ring = pick(nearby);
      const s = Math.random() * ring.P;
      lay.ringPoint(ring, s, _tmp);
      const d2 = dist2(_tmp.x, _tmp.z, px, pz);
      if (d2 < minD * minD || d2 > SPAWN_MAX * SPAWN_MAX) continue;
      if (!initial && this.inView(_tmp.x, _tmp.z)) continue;
      if (this.pool.some(p => p.active && dist2(p.x,p.z,_tmp.x,_tmp.z)<2.25)) continue;
      free.spawn(_tmp.x, _tmp.z, 0);
      free.brave = Math.random() < 0.2;
      this.placeOnRing(free, ring, s, Math.random() < 0.5 ? 1 : -1);
      return true;
    }
    return false;
  }

  /** Spawn a fleeing civilian (ejected driver). */
  spawnFleeing(x, z, fromX, fromZ) {
    const free = this.pool.find((p) => !p.active);
    if (!free) return null;
    free.spawn(x, z, 0);
    free.ring = null;
    this.flee(free, fromX, fromZ, 8);
    return free;
  }

  ejectDriver(v, wasCop) {
    const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    const offset = v.type.size[0] / 2 + 0.75;
    const x = v.x + cy * offset, z = v.z - sy * offset;
    if (wasCop) {
      this.game.police.spawnCopAt(x, z, v.typeId === 'tank' ? 'army' : v.typeId);
    } else {
      this.spawnFleeing(x, z, this.game.player.x, this.game.player.z);
    }
    v.driver = null;
  }

  flee(p, tx, tz, dur = 7) {
    if (!p.alive) return;
    p.state = 'flee';
    p.stateT = dur;
    p.threatX = tx; p.threatZ = tz;
    p.armsUp = false;
    p.cross = null;
  }

  /** World event broadcast: gunshots, explosions, attacks. */
  notify(type, x, z, radius, source = null) {
    const r2 = radius * radius;
    for (const p of this.pool) {
      if (!p.active || !p.alive) continue;
      if (dist2(p.x, p.z, x, z) > r2) continue;
      if (p.state === 'flee' || p.state === 'fight') continue;
      if (type === 'explosion' || type === 'gunshot') {
        if (Math.random() < 0.9) this.flee(p, x, z, rand(6, 11));
        else { p.state = 'cower'; p.stateT = 5; p.armsUp = true; }
      } else if (type === 'attack') {
        if (p.brave && source === 'player') {
          p.state = 'fight'; p.stateT = 14;
        } else this.flee(p, x, z, rand(6, 10));
      }
    }
  }

  update(dt) {
    const g = this.game;
    const cam = g.camera.position;
    const px = g.player.x, pz = g.player.z;
    const ddSq = g.drawDistanceSq * 0.55;
    this.maintainT -= dt;
    if (this.maintainT <= 0) {
      this.maintainT = 0.35;
      let activeN = 0;
      for (const p of this.pool) {
        if (!p.active) continue;
        activeN++;
        const d2 = dist2(p.x, p.z, px, pz);
        const far = d2 > DESPAWN * DESPAWN;
        const deadOld = !p.alive && p.deadT > 10;
        if ((far && !this.inView(p.x, p.z)) || deadOld || d2 > (DESPAWN + 60) ** 2) {
          p.despawn();
          activeN--;
        }
      }
      if (activeN < this.targetCount) this.trySpawn();
      else if (activeN > this.targetCount + 2) {
        // density lowered: retire the farthest hidden ped
        let worst = null, wd = 0;
        for (const p of this.pool) {
          if (!p.active || !p.alive) continue;
          const d2 = dist2(p.x, p.z, px, pz);
          if (d2 > wd && !this.inView(p.x, p.z)) { wd = d2; worst = p; }
        }
        worst?.despawn();
      }
    }

    const lay = g.layout;
    const player = g.player;
    const vehicles = g.vehicles.list;
    const time = g.time;
    for (const p of this.pool) {
      if (!p.active) continue;
      if (!p.alive) {
        p.deadT += dt;
        p.animate(dt, cam, ddSq);
        continue;
      }
      p.stateT -= dt;
      p.cd -= dt;
      // knockback
      if (p.kx || p.kz) {
        p.move(p.kx * dt * 4, p.kz * dt * 4);
        p.kx *= Math.max(0, 1 - 6 * dt); p.kz *= Math.max(0, 1 - 6 * dt);
        if (Math.abs(p.kx) + Math.abs(p.kz) < 0.05) p.kx = p.kz = 0;
      }
      // vehicle awareness / run-over
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        if (!v.active) continue;
        const dx = v.x - p.x, dz = v.z - p.z;
        if (dx * dx + dz * dz > 100) continue;
        const sp = Math.abs(v.speed);
        if (sp < 2.5 || v.wrecked) continue;
        const d = v.distTo(p.x, p.z);
        if (d < 0.5 && v.driver !== null) {
          const src = v.driver === 'player' ? 'player' : 'vehicle';
          p.damage(sp * 7 + 8, src, p.x - v.x, p.z - v.z);
          p.kx += v.vx * 0.2; p.kz += v.vz * 0.2;
          if (src === 'player') {
            g.police.reportCrime(p.alive ? 'hit_ped' : 'kill_ped', p.x, p.z);
            g.audio.thud(p.model.group.position);
          }
        } else if (d < 7 && (p.state === 'walk' || p.state === 'wait' || p.state === 'idle' || p.state === 'cross')) {
          if (v.driver === 'player' && sp > 6) this.flee(p, v.x, v.z, 4);
        }
        if (!p.alive) break;
      }
      if (!p.alive) { p.animate(dt, cam, ddSq); continue; }

      switch (p.state) {
        case 'walk': this._walk(p, dt, lay, time); break;
        case 'idle':
          p.speed = 0;
          if (p.stateT <= 0) p.state = 'walk';
          else if (p.friendly && dist2(p.x,p.z,player.x,player.z)<49) p.faceTo(player.x,player.z,4,dt);
          break;
        case 'wait': this._wait(p, dt, lay, time); break;
        case 'cross': this._cross(p, dt, lay, time); break;
        case 'flee': this._flee(p, dt); break;
        case 'return': this._return(p, dt, lay); break;
        case 'cower':
          p.speed = 0;
          if (p.stateT <= 0) { p.armsUp = false; this.flee(p, p.threatX, p.threatZ, 6); }
          p.faceTo(player.x, player.z, 8, dt);
          break;
        case 'fight': this._fight(p, dt, player); break;
        default: p.state = 'walk';
      }

      // keep out of the player
      const pdx = p.x - player.x, pdz = p.z - player.z;
      const pd = Math.hypot(pdx, pdz);
      if (pd < 0.7 && pd > 0.001 && !player.inVehicle) {
        p.move((pdx / pd) * (0.7 - pd) * 0.6, (pdz / pd) * (0.7 - pd) * 0.6);
      }
      // player aiming a gun at us -> hands up
      if (player.aiming && g.combat.currentWeapon.type === 'ranged' && pd < 14 && p.state !== 'flee' && p.state !== 'cower' && p.state !== 'fight') {
        if (this._facingPlayer(p, player, pd)) {
          p.state = 'cower'; p.stateT = rand(3, 5); p.armsUp = true;
          p.threatX = player.x; p.threatZ = player.z;
        }
      }
      p.animate(dt, cam, ddSq);
    }
  }

  _facingPlayer(p, player, pd) {
    // is the ped inside the player's aim cone?
    const yaw = this.game.cam.yaw;
    const dx = p.x - player.x, dz = p.z - player.z;
    return (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / Math.max(pd, 0.01) > 0.93;
  }

  // ---- behaviours ------------------------------------------------------------------------------
  _walk(p, dt, lay, time) {
    const ring = p.ring;
    if (!ring) { p.state = 'return'; return; }
    const rain = this.game.env.rainF;
    let pace = (p.walkPace ?? 1.45) * (1 + rain * 0.38);
    // Ease into a queue behind slower walkers instead of merging their meshes.
    for (const other of this.pool) {
      if (!other.active || !other.alive || other === p || other.ring !== ring || other.dir !== p.dir) continue;
      if (!['walk', 'idle', 'wait'].includes(other.state)) continue;
      const gap = ((other.s - p.s) * p.dir % ring.P + ring.P) % ring.P;
      if (gap < 2.5) pace = Math.min(pace, Math.max(0, (gap - 0.82) * 1.6));
    }
    p.speed += clamp(pace - p.speed, -dt * 3, dt * 1.6);
    const step = p.speed * dt;
    // corner detection
    let nearest = Infinity, nk = -1;
    for (let k = 0; k < 4; k++) {
      const cs = lay.ringCornerS(ring, k);
      let d = p.dir > 0 ? cs - p.s : p.s - cs;
      d = ((d % ring.P) + ring.P) % ring.P;
      if (d < nearest) { nearest = d; nk = k; }
    }
    if (nearest > 2.2) p.lastCorner = -1;
    if (nearest <= step + 0.02 && p.lastCorner !== nk) {
      p.lastCorner = nk;
      const cs = lay.ringCornerS(ring, nk);
      p.s = cs;
      lay.ringPoint(ring, p.s, _tmp);
      p.x = _tmp.x; p.z = _tmp.z;
      // decide: cross a road, idle or go on
      if (ring.block && Math.random() < 0.45) {
        const options = CityLayout.cornerDirs(nk).map((d) => lay.crossing(ring.block, nk, d)).filter(Boolean);
        if (options.length) {
          p.cross = pick(options);
          p.state = 'wait';
          p.stateT = 28;
          p.speed = 0;
          return;
        }
      }
      if (Math.random() < 0.2) {
        p.state = 'idle';
        p.stateT = rand(2, 7);
        return;
      }
      if (Math.random() < 0.15) p.dir *= -1;
      return;
    }
    // random idle on straights
    if (Math.random() < dt * 0.042 * (1 - rain * 0.9)) {
      p.state = 'idle';
      p.stateT = rand(2, 6);
      return;
    }
    p.s += p.dir * step;
    lay.ringPoint(ring, p.s, _tmp);
    p.x = _tmp.x; p.z = _tmp.z;
    p.yaw = Math.atan2(_tmp.dx * p.dir, _tmp.dz * p.dir);
    void time;
  }

  _crossTarget(p, lay) {
    const t = p.cross;
    return lay.ringPoint(t.target, lay.ringCornerS(t.target, t.corner), _crossPoint);
  }

  _wait(p, dt, lay, time) {
    p.speed = 0;
    const t = this._crossTarget(p, lay);
    p.faceTo(t.x, t.z, 10, dt);
    const dist = Math.hypot(t.x - p.x, t.z - p.z);
    const need = dist / 1.6 + 1.5;
    const rem = lay.redRemaining(p.cross.node, p.cross.axis, time);
    // wait for red lights (cars stopped) and a clear lane
    if (rem >= need && !this._carsNear(p, t)) {
      p.state = 'cross';
      return;
    }
    if (p.stateT <= 0) {
      p.cross = null;
      p.state = 'walk';
      p.dir *= -1;
    }
  }

  _carsNear(p, t) {
    const mx = (p.x + t.x) / 2, mz = (p.z + t.z) / 2;
    const len = Math.hypot(t.x - p.x, t.z - p.z) / 2 + 2;
    for (const v of this.game.vehicles.list) {
      if (!v.active || Math.abs(v.speed) < 0.8) continue;
      if (v.distTo(mx, mz) < len && v.distTo(p.x, p.z) < 12) return true;
    }
    return false;
  }

  _cross(p, dt, lay, time) {
    const t = this._crossTarget(p, lay);
    const dx = t.x - p.x, dz = t.z - p.z;
    const d = Math.hypot(dx, dz);
    const rem = lay.redRemaining(p.cross.node, p.cross.axis, time);
    const sp = rem < 4 ? 3.4 : Math.max(1.7, p.walkPace || 0) + this.game.env.rainF * 0.5;
    p.speed = sp;
    if (d < sp * dt + 0.05) {
      p.x = t.x; p.z = t.z;
      p.ring = p.cross.target;
      p.s = lay.ringCornerS(p.ring, p.cross.corner);
      p.dir = Math.random() < 0.5 ? 1 : -1;
      p.lastCorner = p.cross.corner;
      p.cross = null;
      p.state = 'walk';
      return;
    }
    p.x += (dx / d) * sp * dt;
    p.z += (dz / d) * sp * dt;
    p.yaw = Math.atan2(dx, dz);
  }

  _flee(p, dt) {
    const dx = p.x - p.threatX, dz = p.z - p.threatZ;
    const d = Math.hypot(dx, dz) || 1;
    p.speed = Math.min(p.speed + dt * 8, 6.4);
    const px = dx / d, pz = dz / d;
    // steer around buildings by testing candidate headings
    const lay = this.game.layout;
    let hx = px, hz = pz;
    for (let k = 0; k < 6; k++) {
      const a = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.6;
      const c = Math.cos(a), s = Math.sin(a);
      const tx = px * c - pz * s, tz = px * s + pz * c;
      if (!lay.insideBuilding(p.x + tx * 1.6, p.z + tz * 1.6, p.radius)) { hx = tx; hz = tz; break; }
    }
    p.move(hx * p.speed * dt, hz * p.speed * dt);
    p.yaw = dampAngleSimple(p.yaw, Math.atan2(hx, hz), 12 * dt);
    if (p.stateT <= 0 || d > 70) { p.state = 'return'; p.armsUp = false; }
  }

  _return(p, dt, lay) {
    // walk back to the nearest sidewalk ring
    if (!p.ring || !p.ringTarget) {
      let best = null, bd = Infinity, bs = 0;
      for (const r of lay.rings) {
        const s = lay.ringNearestS(r, p.x, p.z);
        lay.ringPoint(r, s, _tmp);
        const d = dist2(_tmp.x, _tmp.z, p.x, p.z);
        if (d < bd) { bd = d; best = r; bs = s; }
      }
      p.ring = best; p.s = bs;
      lay.ringPoint(best, bs, _tmp);
      p.ringTarget = { x: _tmp.x, z: _tmp.z };
    }
    const t = p.ringTarget;
    const dx = t.x - p.x, dz = t.z - p.z;
    const d = Math.hypot(dx, dz);
    p.speed = 2.6;
    if (d < 0.6) {
      p.ringTarget = null;
      p.dir = Math.random() < 0.5 ? 1 : -1;
      p.state = 'walk';
      p.lastCorner = -1;
      return;
    }
    p.move((dx / d) * p.speed * dt, (dz / d) * p.speed * dt);
    p.yaw = Math.atan2(dx, dz);
    if (p.stateT < -25) { p.ringTarget = null; p.state = 'walk'; }
  }

  _fight(p, dt, player) {
    const dx = player.x - p.x, dz = player.z - p.z;
    const d = Math.hypot(dx, dz);
    p.faceTo(player.x, player.z, 12, dt);
    if (d > 1.3) {
      p.speed = 3.6;
      p.move((dx / d) * p.speed * dt, (dz / d) * p.speed * dt);
      p.attackAnim = -1;
    } else {
      p.speed = 0;
      p.attackT -= dt;
      if (p.attackT <= 0) {
        p.attackT = 1.1;
        p.attackAnim = 0;
        if (!player.inVehicle) player.takeDamage(7, 'ped', p.x, p.z);
        this.game.audio.punch();
      }
    }
    if (p.attackAnim >= 0) {
      p.attackAnim += dt * 3.5;
      if (p.attackAnim >= 1) p.attackAnim = -1;
    }
    if (p.stateT <= 0 || player.inVehicle) { p.state = 'flee'; p.stateT = 6; p.threatX = player.x; p.threatZ = player.z; p.attackAnim = -1; }
  }
}

function dampAngleSimple(a, b, t) {
  let d = (b - a + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  d -= Math.PI;
  return a + d * clamp(t, 0, 1);
}
