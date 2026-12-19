import { Vehicle } from '../vehicles/Vehicle.js';
import { TRAFFIC_TYPES, VEHICLE_TYPES } from '../vehicles/VehicleTypes.js';
import { approachSpeed, canOvertakeTarget, cruiseSpeed, exitBlocked, followingSpeed, planExit, sirenResponse, trafficDemand, turnSignal } from './DrivingPolicy.js';
import { coastExit, coastSlots, coastTarget } from './ParkwayTraffic.js';
import { DIRS } from '../world/CityLayout.js';
import { settings } from '../core/Settings.js';
import { clamp, dist2, pick, rand, angleDiff, wrapAngle } from '../utils/math.js';
import * as THREE from 'three';

const MAX_POOL = 76; // 200% on high, plus space for hijacked or disabled cars
const NEAR = 78, SPAWN_MAX = 148, DESPAWN = 165;
const STOP_BACK = 6.9;
const SHOULDER = 1.15;
const MAX_BREAKDOWNS = 2;
const STUCK_TIMEOUT = 16;
const _frustum = new THREE.Frustum();
const _pv = new THREE.Matrix4();
const _sph = new THREE.Sphere();
const _v3 = new THREE.Vector3();

function visible(x, z) {
  _sph.set(_v3.set(x, 1, z), 5);
  return _frustum.intersectsSphere(_sph);
}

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
    this.responders = [];
    this.closedNodes = new Set();
    this.reservedLanes = new Map();
    this.maintainT = 0;
    this.honkT = 0;
    this.breakdownCd = 18;
  }

  reserveLane(nodeId, dir, reason = 'emergency', duration = 30) {
    if (nodeId == null || dir == null) return;
    this.reservedLanes.set(`${nodeId}:${dir}`, {
      nodeId, dir, reason, expiresAt: (this.game?.time || 0) + duration,
    });
  }

  releaseLane(nodeId, dir) {
    if (nodeId == null || dir == null) return;
    this.reservedLanes.delete(`${nodeId}:${dir}`);
  }

  isLaneReserved(nodeId, dir) {
    const rec = this.reservedLanes.get(`${nodeId}:${dir}`);
    if (!rec) return false;
    if (this.game?.time != null && this.game.time > rec.expiresAt) {
      this.reservedLanes.delete(`${nodeId}:${dir}`);
      return false;
    }
    return true;
  }

  closeNode(nodeId) {
    if (nodeId != null) this.closedNodes.add(nodeId);
  }

  reopenNode(nodeId) {
    if (nodeId != null) this.closedNodes.delete(nodeId);
  }

  isNodeClosed(nodeId) {
    return nodeId != null && this.closedNodes.has(nodeId);
  }

  init() {
    this.ensurePool(this.targetCount + 3);
  }

  // Allocate extra vehicles only when the density slider or a hijack needs them.
  ensurePool(count) {
    while (this.pool.length < Math.min(MAX_POOL, count)) {
      const i = this.pool.length;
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
    const density = (this.game.populationScale ?? 1) * settings.get('trafficDensity') * trafficDemand(this.game.env?.hourOfDay);
    return Math.round(settings.preset.maxTraffic * clamp(density, 0, 2));
  }

  inView(x, z) {
    const cam = this.game.camera;
    _pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    return visible(x, z);
  }

  isAiDriven(v) {
    return v.role === 'traffic' && v.kinematic && v.aiData && !v.aiData.disabled && v.driver === 'npc';
  }

  // A car on the next block behind a building does not fill the road ahead.
  ahead(x, z, distance, fx, fz) {
    const { layout } = this.game;
    const focus = this.game.activeFocus || this.game.player;
    const dx = x - focus.x, dz = z - focus.z;
    if (dx * fx + dz * fz < distance * .8) return false;
    for (let k = 4; k < distance; k += 4) {
      if (layout.insideBuilding(focus.x + dx*k/distance, focus.z + dz*k/distance)) return false;
    }
    return true;
  }

  // Sample both directions of each nearby street, clear of the junctions.
  laneSlots(initial, fx, fz) {
    const { layout } = this.game;
    const focus = this.game.activeFocus || this.game.player;
    const front = [], local = [], approach = [], other = [];
    const add = slot => {
      const { x, z } = slot;
      const distance = Math.hypot(x - focus.x, z - focus.z);
      if (distance < (initial ? 17 : 34) || distance > SPAWN_MAX) return;
      if (!initial && distance < 92 && visible(x, z)) return;
      const ahead = this.ahead(x, z, distance, fx, fz);
      const slots = distance < NEAR ? (ahead ? front : local) : (ahead ? approach : other);
      slots.push(slot);
    };
    coastSlots(focus, add, this.game.mission);
    for (const n of layout.nodes) {
      if (dist2(focus.x, focus.z, n.x, n.z) > (SPAWN_MAX + 70) ** 2) continue;
      for (let d = 0; d < 4; d++) {
        const m = layout.neighbor(n, d);
        if (!m) continue;
        const A = layout.exitPoint(n, d), B = layout.entryPoint(m, d);
        const [dx, dz] = DIRS[d];
        const length = (B.x - A.x)*dx + (B.z - A.z)*dz;
        for (let s = rand(6, 11); s < length - 11; s += rand(16, 21)) {
          const x = A.x + s*dx, z = A.z + s*dz;
          add({ x, z, d, node: m, entry: B, remaining: length - s });
        }
      }
    }
    return { front, local, approach, other };
  }

  laneFree(v, { x, z, d, dir }) {
    const [dx, dz] = dir || DIRS[d];
    const [width, length] = v.type.size;
    for (const o of this.game.vehicles.list) {
      if (!o.active || dist2(o.x, o.z, x, z) > 25 ** 2) continue;
      const ox = o.x - x, oz = o.z - z;
      // Leave braking space along the lane without rejecting the opposing lane.
      const lateral = Math.abs(ox*dz - oz*dx);
      const aligned = Math.abs(Math.sin(o.yaw)*dx + Math.cos(o.yaw)*dz) > .96;
      if (lateral > (width + (aligned ? o.type.size[0] : o.type.size[1]))/2 + .45) continue;
      if (Math.abs(ox*dx + oz*dz) < (length + o.type.size[1])/2 + 10) return false;
    }
    const medic = this.game.emergency?.medic;
    if (medic?.active && dist2(medic.x, medic.z, x, z) < 14 ** 2) return false;
    for (const p of this.game.peds.pool) {
      if (!p.active) continue;
      const px = p.x - x, pz = p.z - z;
      if (Math.abs(px*dz - pz*dx) < width/2 + 1 && Math.abs(px*dx + pz*dz) < length/2 + 9) return false;
    }
    return true;
  }

  _planTurn(a) {
    const { layout } = this.game;
    const road = coastExit(a.node, a.d, this.game.mission);
    let dout = road && Math.random() < .55 ? a.d : planExit(layout, a.node, a.d);
    const nextNode = layout.neighbor(a.node, dout);
    if ((nextNode && this.isNodeClosed(nextNode.id)) || this.isLaneReserved(a.node?.id, dout)) {
      const opp = (a.d + 2) % 4;
      for (const cand of [0, 1, 2, 3]) {
        if (cand === opp || cand === dout) continue;
        const n2 = layout.neighbor(a.node, cand);
        if (n2 && !this.isNodeClosed(n2.id) && !this.isLaneReserved(a.node?.id, cand)) {
          dout = cand;
          break;
        }
      }
    }
    a.dout = dout;
    a.departure = a.dout === a.d ? road : null;
    a.outDir = DIRS[a.dout];
    a.exit = layout.exitPoint(a.node, a.dout);
  }

  spawn(v, { x, z, d, node, entry, remaining, dir, road, pi }) {
    const { layout, worldTime, env } = this.game;
    v.setActive(true);
    v.resetState();
    v.setKinematic(true);
    v.driver = 'npc';
    const [dx, dz] = dir || DIRS[d];
    v.place(x, z, Math.atan2(dx, dz));
    const hw = node?.highway && d % 2 === 1;
    const bus = v.typeId === 'bus';
    const rStyle = Math.random();
    const style = bus ? 'cautious' : rStyle < 0.26 ? 'cautious' : rStyle > 0.78 ? 'impatient' : 'ordinary';
    v.aiData = {
      mode: 'lane', node, entry, d, path: null, pi: 0, disabled: false, disabledT: 0,
      style,
      cruise: (hw ? rand(19, 24) : rand(10.5, 14)) * (bus ? 0.76 : v.typeId === 'sports' ? 1.15 : v.typeId === 'pickup' ? 0.92 : 1),
      signal: 0, panic: 0, blockedT: 0, honkCd: rand(0, 4),
      breakdown: false, breakdownT: 0, breakdownExited: false,
      passing: null, passShift: 0, passOffset: 0, passT: 0, tailT: 0, crashSeverity: 0,
      parkingT: 0, parkingCooldown: rand(12, 30),
    };
    v.speed = Math.min(v.aiData.cruise * .7, 9);
    if (road) {
      v.aiData.mode = 'parkway';
      v.aiData.road = road;
      v.aiData.pi = pi;
      return;
    }
    this._planTurn(v.aiData);
    if (this._lightState(layout, node, d, worldTime) !== 0) {
      v.speed = Math.min(v.speed, approachSpeed(remaining - STOP_BACK - (bus ? 1.95 : 0), 0, env.wetF));
    }
  }

  populate(initial = false) {
    const { player, camera, cam } = this.game;
    const focus = this.game.activeFocus || player;
    const { x, z } = focus;
    const yaw = initial ? player.inVehicle?.yaw ?? focus.yaw ?? player.yaw : cam.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const target = this.targetCount;
    this.lastX = x;
    this.lastZ = z;
    _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);

    let active = 0, unavailable = 0, near = 0, ahead = 0;
    const hidden = [];
    for (const v of this.pool) {
      if (!v.active) continue;
      const distance = Math.hypot(v.x - x, v.z - z);
      const offscreen = !visible(v.x, v.z);
      if (v.role !== 'traffic' || v.driver === 'player') { unavailable++; continue; }
      if (v.stolen || !this.isAiDriven(v)) {
        if (!v.driver && distance > 130 && offscreen) this.recycle(v);
        else unavailable++;
        continue;
      }
      if ((distance > DESPAWN && offscreen) || distance > DESPAWN + 80) {
        this.recycle(v);
        continue;
      }
      active++;
      if (distance < NEAR) near++;
      if (distance < SPAWN_MAX && this.ahead(v.x, v.z, distance, fx, fz)) ahead++;
      if (offscreen) hidden.push({ v, distance });
    }
    hidden.sort((a,b) => a.distance - b.distance);
    while (active > target && hidden.length) {
      this.recycle(hidden.pop().v);
      active--;
    }
    const nearGoal = Math.round(target * .46), aheadGoal = Math.ceil(target * .26);
    const canMove = () => hidden.length && hidden.at(-1).distance > 105;
    if (active >= target && ((near >= nearGoal && ahead >= aheadGoal) || !canMove())) return;

    this.ensurePool(target + unavailable);
    const free = this.pool.filter(v => !v.active).reverse();
    const { front, local, approach, other } = this.laneSlots(initial, fx, fz);
    let budget = initial ? target : 6;
    const fill = (slots, count) => {
      let added = 0;
      while (slots.length && added < count && budget > 0) {
        const moving = active >= target;
        const v = moving ? canMove() && hidden.at(-1).v : free.at(-1);
        if (!v) break;
        const i = Math.floor(Math.random() * slots.length);
        const slot = slots[i];
        slots[i] = slots[slots.length - 1];
        slots.pop();
        if (!this.laneFree(v, slot)) continue;
        if (moving) this.recycle(hidden.pop().v);
        else { free.pop(); active++; }
        this.spawn(v, slot);
        added++;
        budget--;
      }
      return added;
    };
    const added = fill(front, Math.min(aheadGoal - ahead, Math.ceil(target * .17)));
    fill(local, nearGoal - near - added);
    fill(approach, aheadGoal - ahead - added);
    for (const slots of [other, front, local, approach]) fill(slots, target - active);
  }

  update(dt) {
    this.maintainT -= dt;
    const { x, z } = this.game.player;
    const jumped = dist2(x, z, this.lastX, this.lastZ) > 90 ** 2;
    if (this.maintainT <= 0 || jumped) {
      this.maintainT = .3;
      this.populate(jumped);
    }
    if (this.game.state === 'playing') {
      this.breakdownCd -= dt;
      if (this.breakdownCd <= 0) {
        this.breakdownCd = rand(28, 48);
        this._maybeBreakdown();
      }
    }
    for (const v of this.pool) {
      if (!v.active || !v.aiData) continue;
      if (v.aiData.disabled) this._disabled(v, dt);
      else if (v.aiData.breakdown && !v.driver) {
        v.aiData.breakdownT += dt;
        if (v.aiData.breakdownT > 75 && dist2(v.x, v.z, x, z) > 45 ** 2 && !this.inView(v.x, v.z)) {
          this.recycle(v);
        }
      }
    }
  }

  /** Trigger a roadside breakdown on an active lane vehicle (hazards, pull-over, driver steps out). */
  triggerBreakdown(v) {
    const a = v?.aiData;
    if (!a || a.disabled || a.breakdown || a.mode !== 'lane' || v.wrecked) return false;
    a.breakdown = true;
    a.breakdownT = 0;
    a.breakdownExited = false;
    a.passing = null;
    a.passOffset = 0;
    a.signal = 0;
    v.hazards = true;
    return true;
  }

  _maybeBreakdown() {
    let activeBreakdowns = 0;
    for (const v of this.pool) {
      if (v.active && v.aiData?.breakdown) activeBreakdowns++;
    }
    if (activeBreakdowns >= MAX_BREAKDOWNS) return null;
    const { x, z } = this.game.player;
    const candidates = [];
    for (const v of this.pool) {
      if (!v.active || !this.isAiDriven(v) || v.typeId === 'bus' || v.wrecked) continue;
      const a = v.aiData;
      if (a.mode !== 'lane' || a.breakdown || a.pullingOver || a.passing) continue;
      const d2 = dist2(v.x, v.z, x, z);
      if (d2 < 32 ** 2 || d2 > 105 ** 2) continue;
      const [dx, dz] = DIRS[a.d];
      const along = (a.entry.x - v.x) * dx + (a.entry.z - v.z) * dz;
      if (along < 26 || along > 52) continue;
      if (!this._shoulderClear(v, dx, dz)) continue;
      candidates.push(v);
    }
    if (!candidates.length) return null;
    const chosen = pick(candidates);
    this.triggerBreakdown(chosen);
    return chosen;
  }

  // Pick a clear side beside a stopped vehicle (side = -1 curb/right, +1 driver/left).
  _exitPoint(v, side = -1) {
    const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    const offset = v.type.size[0] / 2 + 0.75;
    const lay = this.game.layout;
    for (const s of [side, -side]) {
      const x = v.x + cy * offset * s;
      const z = v.z - sy * offset * s;
      if (!lay.insideBuilding(x, z, 0.45)) return [x, z];
    }
    return [v.x + cy * offset * side, v.z - sy * offset * side];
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
    this.responders.length = 0;
    for (const o of this.game.vehicles.list) {
      if (o.active && o.siren && !o.wrecked && o.speed > 1 &&
        (o.role === 'ems' || o.role === 'police' || o.type?.sirenMount)) this.responders.push(o);
    }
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
    v.aiData.passing = null;
    v.aiData.crashSeverity = Math.hypot((other?.vx || 0) - v.vx, (other?.vz || 0) - v.vz);
    v.hazards = true;
    v.setKinematic(false);
    v.controls.throttle = 0; v.controls.brake = 0.4; v.controls.steer = 0;
    const g = this.game;
    g.audio.honkAt(g.camera.position.distanceTo(v.group.position), 1, v.group.position);
    // An NPC hitting a stationary car is not a crime by its driver.
    if (other?.driver === 'player' && Math.hypot(other.vx, other.vz) > 2.2) {
      g.police.reportCrime('hit_vehicle', v.x, v.z);
    }
  }

  _disabled(v, dt) {
    const a = v.aiData;
    a.disabledT += dt;
    if (v.driver === 'npc' && (a.disabledT > 3.2 || (a.disabledT > 1.4 && Math.abs(v.speed) < 2.2))) {
      const g = this.game;
      const severe = a.crashSeverity > 11 || v.wrecked || v.healthPct < 0.45;
      const [sx, sz] = this._exitPoint(v, severe ? 1 : -1);
      if (severe) {
        g.peds.spawnFleeing(sx, sz, g.player.x, g.player.z);
      } else {
        g.peds.spawnAccidentDriver?.(sx, sz, v.x, v.z, rand(5, 8));
      }
      v.driver = null;
    }
  }

  // Never head into parallel parking or onto the sidewalk to make way.
  // Sweep the strip from lane center to shoulder, including the return path.
  _shoulderClear(v, dx, dz) {
    const { vehicles, peds, player, emergency } = this.game;
    const { entry } = v.aiData;
    const halfL = v.type.size[1] / 2, halfW = v.type.size[0] / 2;
    const ahead = Math.max(12, v.speed * 1.6);
    const occupied = (o, radius) => {
      const along = (o.x - v.x)*dx + (o.z - v.z)*dz;
      if (along < -halfL - radius || along > ahead + halfL + radius) return false;
      const lateral = (o.z - entry.z)*dx - (o.x - entry.x)*dz;
      return lateral > 0 && lateral < halfW + radius + SHOULDER + .4;
    };
    for (const o of vehicles.list) {
      if (o !== v && o.active && occupied(o, o.type.size[1] / 2)) return false;
    }
    for (const p of peds.pool) if (p.active && occupied(p, .4)) return false;
    if (emergency?.medic?.active && occupied(emergency.medic, .4)) return false;
    return !!player.inVehicle || !occupied(player, .4);
  }

  // Check the left passing strip for oncoming traffic, other vehicles, or pedestrians.
  _passClear(v, dx, dz, blocker, shift) {
    const { vehicles, peds, player, emergency } = this.game;
    const { entry } = v.aiData;
    const halfL = v.type.size[1] / 2, halfW = v.type.size[0] / 2;
    const bLat = (blocker.z - entry.z) * dx - (blocker.x - entry.x) * dz;
    if (bLat + shift < halfW + blocker.type.size[0] / 2 + 0.55) return false;
    const bAhead = Math.max(0, (blocker.x - v.x) * dx + (blocker.z - v.z) * dz)
      + blocker.type.size[1] / 2 + Math.max(0, blocker.speed || 0) * 1.8;
    const stripMin = -shift - halfW - 1.6;
    const stripMax = -0.35;
    const inStrip = (o, radius, back, fwd) => {
      const along = (o.x - v.x) * dx + (o.z - v.z) * dz;
      if (along < -halfL - back - radius || along > fwd + halfL + radius) return false;
      const lat = (o.z - entry.z) * dx - (o.x - entry.x) * dz;
      return lat + radius > stripMin && lat - radius < stripMax;
    };
    for (const o of vehicles.list) {
      if (o === v || o === blocker || !o.active) continue;
      const oncoming = (o.vx * dx + o.vz * dz) < -1 || (Math.sin(o.yaw) * dx + Math.cos(o.yaw) * dz) < -0.5;
      const fwd = oncoming ? Math.max(42, bAhead + 24) : bAhead + 12;
      if (inStrip(o, Math.max(o.type.size[0], o.type.size[1]) / 2, 10, fwd)) return false;
    }
    for (const p of peds.pool) if (p.active && inStrip(p, 0.5, 4, bAhead + 10)) return false;
    if (emergency?.medic?.active && inStrip(emergency.medic, 0.5, 4, bAhead + 10)) return false;
    return !!player.inVehicle || !inStrip(player, 0.5, 4, bAhead + 10);
  }

  _lightState(lay, node, d, time) {
    return lay.lightState(node, d % 2, time);
  }

  _think(v, dt) {
    const g = this.game, lay = g.layout;
    const a = v.aiData;
    const time = g.worldTime;
    const T = v.type;
    const halfW = T.size[0] / 2, halfL = T.size[1] / 2;
    a.honkCd -= dt;
    if (a.panic > 0) a.panic -= dt;
    const { wetF, fogF, stormF } = g.env;

    // collision with dynamic bodies -> knocked
    for (const o of g.vehicles.list) {
      if (o === v || !o.active || o.kinematic || o.wrecked) continue;
      if (o === a.passing && Math.abs(o.speed) < 1.2 && v.distTo(o.x, o.z) > o.type.size[0] * 0.5 + 0.15) continue;
      const dx = o.x - v.x, dz = o.z - v.z;
      if (dx * dx + dz * dz > 64) continue;
      // Parallel curb parking leaves less clearance than a car's half-length.
      const side = Math.abs(dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw));
      const angle = v.yaw - o.yaw;
      const extent = Math.abs(Math.cos(angle)) * o.type.size[0] + Math.abs(Math.sin(angle)) * o.type.size[1];
      if (side > (T.size[0] + extent) / 2 + .1) continue;
      const rel = Math.hypot(o.vx - v.vx, o.vz - v.vz);
      if (v.distTo(o.x, o.z) < o.type.size[1] * 0.5 + 0.7 && (rel > 2.2 || Math.abs(o.speed) > 3)) {
        this.knock(v, o);
        return;
      }
    }

    // --- steering target and light/obstacle limits -----------------------------------------
    if (a.mode === 'parkway' && !coastTarget(v)) {
      // Back to grid rules with four waypoints left to brake for the light.
      const { end } = a.road;
      a.node = lay.nearestNode(end.x, end.z);
      a.entry = lay.entryPoint(a.node, a.d);
      a.mode = 'lane';
      a.road = null;
      this._planTurn(a);
    }
    const [dx, dz] = DIRS[a.d];
    let tx, tz;
    const rawLimit = cruiseSpeed(a.cruise, wetF, fogF, stormF, a.style) * (a.panic > 0 ? 1.35 : 1);
    let limit = rawLimit;
    let waitingForLight = false;
    let laneAlong = 0;
    if (a.mode === 'lane') {
      const B = a.entry;
      const along = (B.x - v.x) * dx + (B.z - v.z) * dz;
      laneAlong = along;
      const passedDist = a.passing ? (v.x - a.passing.x) * dx + (v.z - a.passing.z) * dz : 0;
      const passLat = a.passing ? ((a.passing.z - v.z) * dx - (a.passing.x - v.x) * dz) : 0;
      const passClearWidth = a.passing ? halfW + a.passing.type.size[0] / 2 + 0.25 : 0;
      const look = a.passing && passLat < passClearWidth ? 2.6 : 10;
      if (a.d % 2 === 0) { tx = v.x + dx * look; tz = B.z; } else { tx = B.x; tz = v.z + dz * look; }
      const stopDist = along - STOP_BACK - (T.id === 'bus' ? 1.95 : 0);
      if (a.breakdown) {
        a.breakdownT += dt;
        a.passing = null;
        a.passOffset = 0;
        a.pullingOver = false;
        a.signal = 0;
        v.hazards = true;
        if (along > 12 && this._shoulderClear(v, dx, dz)) {
          tx -= dz * SHOULDER;
          tz += dx * SHOULDER;
        }
        limit = 0;
        if (Math.abs(v.speed) < 0.5 && a.breakdownT > 1.8 && !a.breakdownExited && v.driver === 'npc') {
          a.breakdownExited = true;
          v.speed = 0;
          v.yawRate = 0;
          v.braking = false;
          const [sx, sz] = this._exitPoint(v, -1);
          g.peds.spawnAccidentDriver?.(sx, sz, v.x, v.z, rand(6, 10));
          v.driver = null;
          v.setKinematic(false);
          v.body.sleep();
          return;
        }
      }
      if (!a.breakdown && (this.responders.length || a.pullingOver)) {
        const action = sirenResponse(v, this.responders, dx, dz);
        // Leave the box clear for a crossing siren or an oncoming responder
        // whose path we would cut by turning.
        if (action && (action === 'wait' || a.d !== a.dout) && stopDist > 0) {
          limit = Math.min(limit, approachSpeed(stopDist - .2, 0, wetF));
          waitingForLight = true;
        }
        if (action === 'shoulder') limit = Math.min(limit, 5);
        const pullOver = action === 'shoulder' && along > 16 && this._shoulderClear(v, dx, dz);
        if (pullOver) {
          tx -= dz * SHOULDER;
          tz += dx * SHOULDER;
          a.signal = 1;
          a.passing = null;
        } else if (a.pullingOver) {
          a.signal = 0;
        }
        a.pullingOver = pullOver;
      }
      const nextNode = lay.neighbor(a.node, a.dout);
      if ((nextNode && this.isNodeClosed(nextNode.id)) || this.isLaneReserved(a.node?.id, a.dout)) {
        this._planTurn(a);
      }
      const nextAfterReplan = lay.neighbor(a.node, a.dout);
      const closureAhead = this.isNodeClosed(a.node?.id) || (nextAfterReplan && this.isNodeClosed(nextAfterReplan.id)) || this.isLaneReserved(a.node?.id, a.dout);
      if (closureAhead && stopDist > 0) {
        limit = Math.min(limit, approachSpeed(stopDist - .2, 0, wetF));
        waitingForLight = true;
      }
      if (along < Math.max(36, 10 + v.speed * v.speed / 16) && stopDist > 0 && a.exit && exitBlocked(v, g.vehicles.list)) {
        limit = Math.min(limit, approachSpeed(stopDist - .2, 0, wetF));
      }
      if (a.d !== a.dout && !a.pullingOver && !a.breakdown && !a.passing) {
        if (along < Math.max(24, v.speed * 2.7)) a.signal = turnSignal(a.d, a.dout);
        limit = Math.min(limit, approachSpeed(along, a.style === 'cautious' ? 5.2 : a.style === 'impatient' ? 7.0 : 6.2, wetF, stormF));
      }
      // Occasional safe curb parking maneuver on quiet straight blocks
      if (!a.breakdown && !a.pullingOver && !a.passing && a.d === a.dout && T.id !== 'bus' && a.style === 'cautious') {
        if (a.parkingT > 0) {
          a.parkingT -= dt;
          a.signal = 1;
          tx -= dz * (SHOULDER * 0.95);
          tz += dx * (SHOULDER * 0.95);
          limit = Math.min(limit, a.parkingT > 2.2 ? 3.5 : 0);
        } else {
          a.parkingCooldown -= dt;
          if (a.parkingCooldown <= 0 && along > 26 && along < 48 && Math.random() < 0.08 && this._shoulderClear(v, dx, dz)) {
            a.parkingT = rand(4.5, 7.5);
            a.parkingCooldown = rand(28, 50);
          } else if (a.parkingCooldown <= 0) {
            a.parkingCooldown = rand(14, 24);
          }
        }
      }
      // A stop belongs to the eastbound curb. Dwell once per block and keep the bus
      // stopped while passengers are in the doorway.
      if (T.id === 'bus' && a.d === 0 && a.served !== a.node.id) {
        const stop = lay.props.busStops.find(s => Math.abs(s.z - B.z - 6.75) < 1 && Math.abs(s.x - B.x + 28) < 6);
        if (stop) {
          const gap = stop.x - v.x;
          if (gap > 0.65) limit = Math.min(limit, approachSpeed(gap, 0, wetF, stormF));
          else if (gap > -3.5) {
            limit = 0;
            waitingForLight = true;
            a.dwell = (a.dwell || 0) + dt;
            if (a.dwell >= 3.6 && !v.doorBusy) { a.served = a.node.id; a.dwell = 0; }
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
      if (a.passing) {
        a.passT += dt;
        const cleared = !a.passing.active || passedDist > T.size[1] / 2 + a.passing.type.size[1] / 2 + 3.2;
        const abort = waitingForLight || a.pullingOver || a.breakdown || along < 12 || a.passT > 9;
        if (cleared || abort) {
          a.passing = null;
          if (!a.pullingOver && a.d === a.dout) a.signal = a.passOffset > 0.35 ? 1 : 0;
        } else {
          a.passOffset = a.passShift;
          a.signal = -1;
          const movingPass = (a.passing.speed || 0) >= 1.2;
          limit = movingPass
            ? Math.min(rawLimit * 1.15, 16)
            : passLat < passClearWidth ? Math.min(limit, 3.8) : Math.min(limit, 9.5);
        }
      } else if (a.passOffset > 0) {
        a.passOffset = Math.max(0, a.passOffset - dt * 2.5);
        if (!a.pullingOver && !a.breakdown && a.d === a.dout) {
          a.signal = a.passOffset > 0.25 ? 1 : 0;
        }
      }
      if (a.passOffset > 0.01 && !a.pullingOver && !a.breakdown) {
        tx += dz * a.passOffset;
        tz -= dx * a.passOffset;
      }
      if (along <= 0.4) {
        // enter the intersection
        const n = a.node;
        a.passing = null;
        a.passOffset = 0;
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
        if (a.pi >= a.path.length && a.departure) {
          a.mode = 'parkway';
          a.road = a.departure;
          a.departure = a.path = null;
          a.pi = 1;
          a.signal = 0;
        } else if (a.pi >= a.path.length) {
          a.node = lay.neighbor(a.node, a.dout);
          a.d = a.dout;
          a.mode = 'lane';
          a.path = null;
          if (!a.node) { this.recycle(v); return; }
          a.signal = 0;
          this._planTurn(a);
          const [ndx, ndz] = DIRS[a.d];
          tx = v.x + ndx * 10; tz = v.z + ndz * 10;
          const B = a.entry = lay.entryPoint(a.node, a.d);
          if (a.d % 2 === 0) tz = B.z; else tx = B.x;
        }
      }
    }

    if (a.mode === 'parkway') {
      const p = a.road.lane[a.pi];
      tx = p.x; tz = p.z;
    }

    // --- obstacle avoidance -----------------------------------------------------------------------
    const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    let gap = Infinity, blocker = null;
    {
      for (const o of g.vehicles.list) {
        if (o === v || !o.active) continue;
        if (o === a.passing && a.mode === 'lane') {
          const roadLat = (o.z - v.z) * dx - (o.x - v.x) * dz;
          const roadFwd = (o.x - v.x) * dx + (o.z - v.z) * dz - halfL - o.type.size[1] / 2;
          if (roadLat >= halfW + o.type.size[0] / 2 + 0.15 || roadFwd < -0.5) continue;
          if (roadFwd < gap) { gap = roadFwd; blocker = o; }
          continue;
        }
        const ox = o.x - v.x, oz = o.z - v.z;
        if (ox * ox + oz * oz > 56 ** 2) continue;
        const f = ox * sy + oz * cy, r = -ox * cy + oz * sy;
        if (f <= 0) continue;
        // Use the same footprint as the impact check. A turning vehicle's
        // front corner can extend well into our lane before its center does.
        const [width, length] = o.type.size;
        if (Math.abs(r) > halfW + Math.hypot(width, length) / 2 + .15) continue;
        const angle = (o.yaw ?? v.yaw) - v.yaw;
        const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
        if (Math.abs(r) < halfW + (width*c + length*s) / 2 + .15) {
          const gp = f - halfL - (length*c + width*s) / 2;
          if (gp < gap) { gap = gp; blocker = o; }
        }
      }
      for (const ped of g.peds.pool) {
        if (!ped.active || (!ped.alive && !ped.awaitingMedic)) continue;
        const gp = pedestrianGap(v, ped, sy, cy, halfW, halfL);
        if (gp < gap) { gap = gp; blocker = null; }
      }
      const medic = g.emergency?.medic;
      if (medic?.active) {
        const gp = pedestrianGap(v, medic, sy, cy, halfW, halfL);
        if (gp < gap) { gap = gp; blocker = null; }
      }
      if (g.state === 'playing' && g.player.alive && !g.player.inVehicle) {
        const gp = pedestrianGap(v, g.player, sy, cy, halfW, halfL);
        if (gp < gap) { gap = gp; blocker = null; }
      }
    }
    if (gap < Infinity) {
      if (a.passing && blocker === a.passing) {
        // Keep creeping while steering out into the passing lane so kinematic yaw can clear the target.
        const passCrawl = (a.passing.speed || 0) >= 1.2
          ? Math.max(5.5, a.passing.speed + 2.5)
          : gap > 0.35 ? 3.8 : 2.2;
        limit = Math.min(limit, passCrawl);
      } else {
        const lead = blocker ? Math.max(0, blocker.vx * sy + blocker.vz * cy) : 0;
        limit = Math.min(limit, followingSpeed(gap, lead, wetF, fogF, a.style));
      }
    }

    const tryOvertake = () => {
      if (!canOvertakeTarget(v, blocker, waitingForLight, laneAlong, rawLimit)) return false;
      const bLat = (blocker.z - a.entry.z) * dx - (blocker.x - a.entry.x) * dz;
      const shift = clamp(Math.max(3.2, (T.size[0] + blocker.type.size[0]) / 2 + 1.35 - bLat), 3.1, 4.2);
      if (!this._passClear(v, dx, dz, blocker, shift)) return false;
      a.passing = blocker;
      a.passShift = shift;
      a.passOffset = shift;
      a.passT = 0;
      a.signal = -1;
      a.blockedT = 0;
      a.tailT = 0;
      return true;
    };

    // stuck & overtake initiation logic
    if (!waitingForLight && !a.breakdown && Math.abs(v.speed) < 0.4 && limit < 0.5) {
      a.blockedT += dt;
      a.tailT = 0;
      if (a.blockedT > 1.0) tryOvertake();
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
    } else {
      a.blockedT = Math.max(0, a.blockedT - dt);
      if (!waitingForLight && !a.breakdown && !a.passing && blocker && gap < 10.5 && (blocker.speed || 0) >= 2.0 && blocker.speed < rawLimit - 2.4) {
        a.tailT = (a.tailT || 0) + dt;
        if (a.tailT > 0.9) tryOvertake();
      } else {
        a.tailT = 0;
      }
    }

    // --- speed & steering ---------------------------------------------------------------------------------
    const acc = limit > v.speed ? 3.6 * (1 - 0.28 * wetF) : 11;
    v.braking = limit < v.speed - 0.05 || limit < 0.1;
    v.speed += clamp(limit - v.speed, -acc * dt, acc * dt);
    if (v.speed < 0.02 && limit < 0.05) v.speed = 0;
    const want = Math.atan2(tx - v.x, tz - v.z);
    const diff = angleDiff(v.yaw, want);
    const rate = a.passing ? clamp(Math.abs(v.speed) * 0.85, 2.0, 3.2) : clamp(Math.abs(v.speed) * 0.35, 0.3, 2.6);
    v.yawRate = dt > 0 ? clamp(diff / dt, -rate, rate) : 0;
    v.yaw = wrapAngle(v.yaw + v.yawRate * dt);
    v.controls.steer = clamp(-diff * 1.5, -1, 1);
  }
}
