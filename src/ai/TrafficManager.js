import { Vehicle } from '../vehicles/Vehicle.js';
import { TRAFFIC_TYPES, VEHICLE_TYPES } from '../vehicles/VehicleTypes.js';
import { approachSpeed, cruiseSpeed, followingSpeed, planExit, turnSignal } from './DrivingPolicy.js';
import { DIRS } from '../world/CityLayout.js';
import { settings } from '../core/Settings.js';
import { clamp, dist2, pick, rand, angleDiff, wrapAngle } from '../utils/math.js';
import * as THREE from 'three';

const POOL = 22;
const SPAWN_MIN = 70, SPAWN_MAX = 150, DESPAWN = 190;
const STOP_BACK = 6.9;
const STUCK_TIMEOUT = 16;
const _frustum = new THREE.Frustum();
const _pv = new THREE.Matrix4();
const _sph = new THREE.Sphere();
const _v3 = new THREE.Vector3();

function pedestrianGap(vehicle, ped, sinYaw, cosYaw, halfWidth, halfLength) {
  const dx = ped.x - vehicle.x, dz = ped.z - vehicle.z;
  const forward = dx * sinYaw + dz * cosYaw;
  const lateral = -dx * cosYaw + dz * sinYaw;
  // Include stopping distance at highway speed, without reacting to a
  // pedestrian many blocks ahead or on the other side of an upcoming turn.
  const horizon = Math.max(14, vehicle.speed * vehicle.speed / 16 + halfLength + 3);
  return forward > 0 && forward < horizon && Math.abs(lateral) < halfWidth + 0.7
    ? forward - halfLength - 0.3
    : Infinity;
}

/** Lane-following traffic that obeys traffic lights and avoids obstacles. */
export class TrafficManager {
  constructor(game) {
    this.game = game;
    this.pool = [];
    this.maintainT = 0;
    this.honkT = 0;
  }

  init() {
    for (let i = 0; i < POOL; i++) {
      const t = i === 1 || i === 10 ? 'bus' : i === 2 ? 'spider' : i === 4 ? 'summit' : i === 6 ? 'volta' : pick(TRAFFIC_TYPES);
      const v = new Vehicle(this.game, t, pick(VEHICLE_TYPES[t].colors), 'traffic');
      v.pooled = true;
      v.setKinematic(true);
      v.setActive(false);
      this.game.vehicles.list.push(v);
      this.pool.push(v);
    }
  }

  get targetCount() {
    return Math.round(10 * settings.get('trafficDensity') * settings.preset.maxTraffic);
  }

  inView(x, z) {
    const cam = this.game.camera;
    _pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    _sph.set(_v3.set(x, 1, z), 4);
    return _frustum.intersectsSphere(_sph);
  }

  isAiDriven(v) {
    return v.role === 'traffic' && v.kinematic && v.aiData && !v.aiData.disabled && v.driver === 'npc';
  }

  /** Put a pooled vehicle on a lane segment. */
  spawn(v, initial = false) {
    const g = this.game, lay = g.layout;
    const px = g.player.x, pz = g.player.z;
    const nearby = lay.nodes.filter(n => dist2(px, pz, n.x, n.z) <= (SPAWN_MAX + 65) ** 2);
    if (!nearby.length) return false;
    for (let tries = 0; tries < 16; tries++) {
      const n = pick(nearby);
      const d = Math.floor(Math.random() * 4);
      const m = lay.neighbor(n, d);
      if (!m) continue;
      const A = lay.exitPoint(n, d), B = lay.entryPoint(m, d);
      const t = rand(0.1, 0.85);
      const x = A.x + (B.x - A.x) * t, z = A.z + (B.z - A.z) * t;
      const d2 = dist2(x, z, px, pz);
      if (d2 < SPAWN_MIN * SPAWN_MIN * (initial ? 0.25 : 1) || d2 > SPAWN_MAX * SPAWN_MAX) continue;
      if (!initial && this.inView(x, z)) continue;
      // lane free?
      let blocked = false;
      for (const o of g.vehicles.list) {
        if (o !== v && o.active && dist2(o.x, o.z, x, z) < 100) { blocked = true; break; }
      }
      if (blocked) continue;
      v.setActive(true);
      v.resetState();
      v.setKinematic(true);
      v.driver = 'npc';
      v.stolen = false;
      v.place(x, z, Math.atan2(DIRS[d][0], DIRS[d][1]));
      const hw = n.highway && d % 2 === 1;
      v.aiData = {
        mode: 'lane', node: m, entry: B, d, path: null, pi: 0, disabled: false, disabledT: 0,
        cruise: (hw ? rand(19, 24) : rand(10.5, 14)) * (v.typeId === 'bus' ? 0.76 : v.typeId === 'sports' ? 1.15 : v.typeId === 'pickup' ? 0.92 : 1),
        dout: planExit(lay, m, d), signal: 0, panic: 0, blockedT: 0, honkCd: rand(0, 4),
      };
      v.speed = v.aiData.cruise * 0.7;
      return true;
    }
    return false;
  }

  update(dt) {
    const g = this.game;
    const px = g.player.x, pz = g.player.z;
    this.maintainT -= dt;
    if (this.maintainT <= 0) {
      this.maintainT = 0.5;
      let active = 0;
      for (const v of this.pool) {
        if (!v.active) continue;
        // recycle stolen/disabled vehicles when abandoned
        if (v.stolen && v.driver === null && dist2(v.x, v.z, px, pz) > 130 * 130 && !this.inView(v.x, v.z)) {
          this.recycle(v);
          continue;
        }
        if (v.stolen) continue;
        const d2 = dist2(v.x, v.z, px, pz);
        if (d2 > DESPAWN * DESPAWN || (d2 > 110 * 110 && !this.inView(v.x, v.z) && v.aiData?.disabled && v.driver === null)) {
          if (!this.inView(v.x, v.z) || d2 > (DESPAWN + 80) ** 2) { this.recycle(v); continue; }
        }
        active++;
      }
      if (active < this.targetCount) {
        const free = this.pool.find((v) => !v.active);
        if (free) this.spawn(free);
      } else if (active > this.targetCount + 2) {
        let w = null, wd = 0;
        for (const v of this.pool) {
          if (!v.active || v.stolen || v.driver === 'player') continue;
          const d2 = dist2(v.x, v.z, px, pz);
          if (d2 > wd && !this.inView(v.x, v.z)) { wd = d2; w = v; }
        }
        if (w) this.recycle(w);
      }
    }
    for (const v of this.pool) {
      if (!v.active || !v.aiData) continue;
      if (v.aiData.disabled) this._disabled(v, dt);
    }
  }

  recycle(v) {
    if (v.driver === 'player') return;
    v.setActive(false);
    v.stolen = false;
    v.aiData = null;
    v.setKinematic(true);
    v.resetState();
    v.body.setLinearDamping(0.2);
  }

  fixedStep(dt) {
    for (const v of this.pool) {
      if (!v.active || !v.kinematic) continue;
      if (this.isAiDriven(v)) this._think(v, dt);
      if (v.active && v.kinematic) v.kinematicStep(dt);
    }
  }

  /** Player or police rammed us: become a dynamic wreck-able vehicle. */
  knock(v, other) {
    if (!v.aiData || v.aiData.disabled) return;
    v.aiData.disabled = true;
    v.aiData.disabledT = 0;
    v.setKinematic(false);
    v.controls.throttle = 0; v.controls.brake = 0.4; v.controls.steer = 0;
    const g = this.game;
    g.audio.honkAt(g.camera.position.distanceTo(v.group.position), 1, v.group.position);
    if (other && other.driver === 'player') g.police.reportCrime('hit_vehicle', v.x, v.z);
  }

  _disabled(v, dt) {
    const a = v.aiData;
    a.disabledT += dt;
    if (v.driver === 'npc' && a.disabledT > 3.2) {
      // driver bails out
      const g = this.game;
      const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
      g.peds.spawnFleeing(v.x + cy * 1.7, v.z - sy * 1.7, g.player.x, g.player.z);
      v.driver = null;
    }
  }

  _lightState(lay, node, d, time) {
    return lay.lightState(node, d % 2, time);
  }

  _think(v, dt) {
    const g = this.game, lay = g.layout;
    const a = v.aiData;
    const time = g.worldTime;
    const T = v.type;
    a.honkCd -= dt;
    if (a.panic > 0) a.panic -= dt;
    const { wetF, fogF, stormF } = g.env;

    // collision with dynamic bodies -> knocked
    for (const o of g.vehicles.list) {
      if (o === v || !o.active || o.kinematic || o.wrecked) continue;
      const dx = o.x - v.x, dz = o.z - v.z;
      if (dx * dx + dz * dz > 64) continue;
      const rel = Math.hypot(o.vx - v.vx, o.vz - v.vz);
      if (v.distTo(o.x, o.z) < o.type.size[1] * 0.5 + 0.7 && (rel > 2.2 || Math.abs(o.speed) > 3)) {
        this.knock(v, o);
        return;
      }
    }

    // --- steering target and light/obstacle limits -----------------------------------------
    const [dx, dz] = DIRS[a.d];
    let tx, tz;
    let limit = cruiseSpeed(a.cruise, wetF, fogF, stormF) * (a.panic > 0 ? 1.35 : 1);
    let waitingForLight = false;
    if (a.mode === 'lane') {
      const B = a.entry;
      const along = (B.x - v.x) * dx + (B.z - v.z) * dz;
      if (a.d % 2 === 0) { tx = v.x + dx * 10; tz = B.z; } else { tx = B.x; tz = v.z + dz * 10; }
      if (a.d !== a.dout) {
        if (along < Math.max(22, v.speed * 2.5)) a.signal = turnSignal(a.d, a.dout);
        limit = Math.min(limit, approachSpeed(along, 6.2, wetF));
      }
      // traffic light stop
      const stopDist = along - STOP_BACK - (T.id === 'bus' ? 1.95 : 0);
      // A stop belongs to the eastbound curb. Dwell once per block and
      // leave the normal pedestrian and vehicle gap checks in effect.
      if (T.id === 'bus' && a.d === 0 && a.served !== a.node.id) {
        const stop = lay.props.busStops.find(s => Math.abs(s.z - B.z - 6.75) < 1 && Math.abs(s.x - B.x + 28) < 6);
        if (stop) {
          const gap = stop.x - v.x;
          if (gap > 0.65) limit = Math.min(limit, approachSpeed(gap, 0, wetF));
          else if (gap > -3.5) {
            limit = 0;
            waitingForLight = true;
            a.dwell = (a.dwell || 0) + dt;
            if (a.dwell >= 3.6) { a.served = a.node.id; a.dwell = 0; }
          }
        }
      }
      const st = this._lightState(lay, a.node, a.d, time);
      if (st !== 0 && stopDist > -1.0) {
        const sp = Math.abs(v.speed);
        const canClear = st === 1 && stopDist < (sp * sp) / (2 * 5.5) * 0.9;
        if (!canClear) {
          waitingForLight = true;
          limit = Math.min(limit, approachSpeed(stopDist - 0.2, 0, wetF));
        }
      }
      if (along <= 0.4) {
        // enter the intersection
        const n = a.node;
        a.path = lay.turnPath(n, a.d, a.dout, 5);
        a.pi = 1;
        a.mode = 'turn';
      }
    }
    if (a.mode === 'turn') {
      const p = a.path[a.pi];
      tx = p.x; tz = p.z;
      if (a.d !== a.dout) limit = Math.min(limit, 7);
      if (Math.hypot(tx - v.x, tz - v.z) < 2.4) {
        a.pi++;
        if (a.pi >= a.path.length) {
          a.node = lay.neighbor(a.node, a.dout);
          a.d = a.dout;
          a.mode = 'lane';
          a.path = null;
          if (!a.node) { this.recycle(v); return; }
          a.signal = 0;
          a.dout = planExit(lay, a.node, a.d);
          const [ndx, ndz] = DIRS[a.d];
          tx = v.x + ndx * 10; tz = v.z + ndz * 10;
          const B = a.entry = lay.entryPoint(a.node, a.d);
          if (a.d % 2 === 0) tz = B.z; else tx = B.x;
        }
      }
    }

    // --- obstacle avoidance -----------------------------------------------------------------------
    const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    let gap = Infinity, blocker = null;
    const halfW = T.size[0] / 2, halfL = T.size[1] / 2;
    {
      for (const o of g.vehicles.list) {
        if (o === v || !o.active) continue;
        const ox = o.x - v.x, oz = o.z - v.z;
        if (ox * ox + oz * oz > 56 ** 2) continue;
        const f = ox * sy + oz * cy, r = -ox * cy + oz * sy;
        if (f <= 0) continue;
        const ohw = o.type.size[0] / 2;
        // oncoming/crossing cars matter only if they are laterally close
        if (Math.abs(r) < halfW + ohw + 0.15) {
          const gp = f - halfL - o.type.size[1] / 2;
          if (gp < gap) { gap = gp; blocker = o; }
        }
      }
      for (const ped of g.peds.pool) {
        if (!ped.active || !ped.alive) continue;
        const gp = pedestrianGap(v, ped, sy, cy, halfW, halfL);
        if (gp < gap) { gap = gp; blocker = null; }
      }
      if (g.state === 'playing' && g.player.alive && !g.player.inVehicle) {
        const gp = pedestrianGap(v, g.player, sy, cy, halfW, halfL);
        if (gp < gap) { gap = gp; blocker = null; }
      }
    }
    if (gap < Infinity) {
      const lead = blocker ? Math.max(0, blocker.vx * sy + blocker.vz * cy) : 0;
      limit = Math.min(limit, followingSpeed(gap, lead, wetF, fogF));
    }

    // stuck logic
    if (!waitingForLight && Math.abs(v.speed) < 0.4 && limit < 0.5) {
      a.blockedT += dt;
      if (a.blockedT > 3 && blocker && blocker.driver === 'player' && a.honkCd <= 0) {
        a.honkCd = 3.5;
        g.audio.honkAt(g.camera.position.distanceTo(v.group.position), 1, v.group.position);
      }
      // Never drive through a queue or a crossing pedestrian. Free a stuck
      // pool slot only when well outside the player's view.
      if (a.blockedT > STUCK_TIMEOUT && dist2(v.x, v.z, g.player.x, g.player.z) > 45 ** 2 && !this.inView(v.x, v.z)) {
        this.recycle(v);
        return;
      }
    } else a.blockedT = Math.max(0, a.blockedT - dt);

    // --- speed & steering ---------------------------------------------------------------------------------
    const acc = limit > v.speed ? 3.6 * (1 - 0.28 * wetF) : 11;
    v.braking = limit < v.speed - 0.05 || limit < 0.1;
    v.speed += clamp(limit - v.speed, -acc * dt, acc * dt);
    if (v.speed < 0.02 && limit < 0.05) v.speed = 0;
    const want = Math.atan2(tx - v.x, tz - v.z);
    const diff = angleDiff(v.yaw, want);
    const rate = clamp(Math.abs(v.speed) * 0.35, 0.3, 2.6);
    v.yawRate = dt > 0 ? clamp(diff / dt, -rate, rate) : 0;
    v.yaw = wrapAngle(v.yaw + v.yawRate * dt);
    v.controls.steer = clamp(-diff * 1.5, -1, 1);
  }
}
