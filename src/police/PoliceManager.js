import { Vehicle } from '../vehicles/Vehicle.js';
import { Pedestrian } from '../ai/Pedestrian.js';
import { RAY_STATIC } from '../physics/PhysicsWorld.js';
import { clamp, dist2, rand, pick, angleDiff, wrapAngle } from '../utils/math.js';
import { DIRS } from '../world/CityLayout.js';
import * as THREE from 'three';

const CAR_POOL = 8;
const COP_POOL = 8;
const CARS_BY_STARS = [0, 1, 2, 3, 5, 7];
const COPS_BY_STARS = [0, 2, 2, 3, 5, 6];
const SPEED_FRAC = [0, 0.55, 0.75, 0.88, 0.97, 1.0];

const CRIMES = {
  gunfire: { min: 1, witness: 'cop', add: 0 },
  hit_ped: { min: 1, witness: 'cop', add: 0 },
  kill_ped: { min: 1, witness: 'any', add: 0 },
  hit_vehicle: { min: 1, witness: 'any', add: 0 },
  shoot_vehicle: { min: 1, witness: 'any', add: 0 },
  carjack: { min: 1, witness: 'any', add: 0 },
  carjack_cop: { min: 2, witness: 'none', add: 0 },
  shoot_cop_car: { min: 2, witness: 'none', add: 0 },
  assault_cop: { min: 2, witness: 'none', add: 0 },
  kill_cop: { min: 3, witness: 'none', add: 1 },
  explosion: { min: 2, witness: 'any', add: 0 },
};
const _frustum = new THREE.Frustum();
const _pv = new THREE.Matrix4();
const _sph = new THREE.Sphere();
const _v3 = new THREE.Vector3();
const _tmp = {};

const COP_OUTFIT = {
  skin: 0xe0ac86, hair: 0x2b1d14, shirt: 0x24509e, pants: 0x151c2e, shoes: 0x111111,
  hat: 'cap', hatColor: 0x151c2e, style: 'police', build: [1.03, 1.02],
};
const SWAT_OUTFIT = {
  skin: 0xc68a64, hair: 0x111111, shirt: 0x1a1d22, pants: 0x1a1d22, shoes: 0x0a0a0a,
  hat: 'helmet', hatColor: 0x23272e, style: 'swat', backpack: true, build: [1.08, 1.04],
};

/** Five-star wanted system, police cars and foot officers. */
export class PoliceManager {
  constructor(game) {
    this.game = game;
    this.wanted = 0;
    this.evadeT = 0;
    this.seenNow = false;
    this.lastKnown = { x: 0, z: 0 };
    this.cars = [];
    this.cops = [];
    this.spawnT = 0;
    this.arrestT = 0;
    this.sightT = 0;
    this.lastCrimeT = -99;
    this.graceT = 0;
    this.sirenDist = -1;
    this.sirenVehicle = null;
    this._seeCache = new Map();
  }

  init() {
    for (let i = 0; i < CAR_POOL; i++) {
      const v = new Vehicle(this.game, 'police', 0xffffff, 'police');
      v.pooled = true;
      v.setActive(false);
      v.ai = null;
      this.game.vehicles.list.push(v);
      this.cars.push(v);
    }
    for (let i = 0; i < COP_POOL; i++) {
      const p = new Pedestrian(this.game, 'cop', COP_OUTFIT);
      p.maxHealth = 70;
      p.model.setWeapon('pistol');
      this.cops.push(p);
    }
  }

  reset() {
    this.wanted = 0;
    this.sirenDist = -1;
    this.sirenVehicle = null;
    this.evadeT = 0;
    this.arrestT = 0;
    for (const v of [...this.cars]) if (v.active && v.driver !== 'player') this._releaseCar(v);
    for (const c of this.cops) if (c.active) c.despawn();
    this.game.hud?.setWanted(0, false);
  }

  get activeCops() {
    return this.cops.filter((c) => c.active && c.alive);
  }

  inView(x, z) {
    const cam = this.game.camera;
    _pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    _sph.set(_v3.set(x, 1, z), 4);
    return _frustum.intersectsSphere(_sph);
  }

  // ---- crime & wanted level --------------------------------------------------------------------------
  witnessed(kind, x, z) {
    if (kind === 'none') return true;
    const g = this.game;
    for (const c of this.cops) if (c.active && c.alive && dist2(c.x, c.z, x, z) < 80 * 80) return true;
    for (const v of this.cars) if (v.active && !v.wrecked && v.driver === 'cop' && dist2(v.x, v.z, x, z) < 90 * 90) return true;
    for (const v of g.traffic.pool) if (v.active && v.typeId === 'police' && dist2(v.x, v.z, x, z) < 90 * 90) return true;
    if (kind === 'any') {
      for (const p of g.peds.pool) if (p.active && p.alive && dist2(p.x, p.z, x, z) < 28 * 28) return Math.random() < 0.8;
    }
    return false;
  }

  reportCrime(type, x, z) {
    const c = CRIMES[type];
    if (!c) return;
    const g = this.game;
    if (g.state !== 'playing') return;
    g.economy.stats.crimes++;
    if (!this.witnessed(c.witness, x, z)) return;
    this.lastCrimeT = g.time;
    this.lastKnown.x = g.player.x; this.lastKnown.z = g.player.z;
    this.setWanted(Math.max(this.wanted, c.min) + (this.wanted >= c.min ? c.add : 0));
    this.evadeT = 0;
  }

  setWanted(n) {
    n = clamp(Math.round(n), 0, 5);
    if (n === this.wanted) return;
    const up = n > this.wanted;
    this.wanted = n;
    this.evadeT = 0;
    this.arrestT = 0;
    const g = this.game;
    if (up) {
      g.audio.wantedUp();
      g.hud?.toast(`Wanted level ${n} ★`, 'warn', 1800);
    } else {
      g.audio.wantedDown();
      if (n === 0) g.hud?.toast('Wanted level cleared — you lost the police', 'good', 2600);
    }
    g.hud?.setWanted(n, false);
    g.events.emit('wanted', n);
  }

  onPlayerHonk() { /* honking can distract but is not a crime */ }

  // ---- AI helpers ------------------------------------------------------------------------------------
  canSee(unit, x, z, range) {
    const g = this.game;
    const key = unit;
    const now = g.time;
    const c = this._seeCache.get(key);
    if (c && now - c.t < 0.35) return c.v;
    const night = g.env.nightF;
    const r = range * (1 - night * 0.25);
    const p = g.player;
    let v = false;
    const d2 = dist2(unit.x, unit.z, p.x, p.z);
    if (d2 < r * r) v = g.physics.lineOfSight(unit.x, 1.5, unit.z, p.x, 1.3, p.z);
    this._seeCache.set(key, { t: now, v });
    return v;
  }

  graphPath(from, to) {
    const lay = this.game.layout;
    if (from === to) return [from];
    const prev = new Map([[from.id, null]]);
    const q = [from];
    while (q.length) {
      const n = q.shift();
      if (n === to) break;
      for (let d = 0; d < 4; d++) {
        const m = lay.neighbor(n, d);
        if (m && !prev.has(m.id)) { prev.set(m.id, n); q.push(m); }
      }
    }
    const out = [];
    let cur = to;
    while (cur) { out.push(cur); cur = prev.get(cur.id); }
    return out.reverse();
  }

  // ---- update ------------------------------------------------------------------------------------------------
  update(dt) {
    const g = this.game, p = g.player;
    const stars = this.wanted;
    if (this.graceT > 0) this.graceT -= dt;

    // convert ambient police traffic when crime is active
    if (stars > 0) {
      for (const v of g.traffic.pool) {
        if (v.active && v.typeId === 'police' && v.driver === 'npc' && !v.stolen && v.aiData && !v.aiData.disabled && dist2(v.x, v.z, p.x, p.z) < 160 * 160) {
          this.commandeer(v);
        }
      }
    }

    // --- sight & evasion
    let seen = false;
    this.sirenDist = -1;
    this.sirenVehicle = null;
    if (stars > 0 && p.alive) {
      for (const c of this.cops) {
        if (!c.active || !c.alive) continue;
        if (this.canSee(c, p.x, p.z, 55)) { seen = true; break; }
      }
      if (!seen) {
        for (const v of this.cars) {
          if (!v.active || v.wrecked || v.driver !== 'cop') continue;
          if (this.canSee(v, p.x, p.z, 70)) { seen = true; break; }
        }
      }
    }
    for (const v of this.cars) {
      if (v.active && v.siren && !v.wrecked) {
        const d = Math.sqrt(dist2(v.x, v.z, p.x, p.z));
        if (this.sirenDist < 0 || d < this.sirenDist) {
          this.sirenDist = d;
          this.sirenVehicle = v;
        }
      }
    }
    this.seenNow = seen;
    if (stars > 0) {
      const need = 10 + stars * 5;
      if (seen) {
        this.lastKnown.x = p.x; this.lastKnown.z = p.z;
        this.evadeT = 0;
      } else {
        this.evadeT += dt;
        if (this.evadeT >= need) this.setWanted(stars - 1);
      }
      g.hud?.setWanted(this.wanted, seen, this.evadeT / need);
    }

    // --- spawning
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this.spawnT = 1.1;
      this.maintainUnits();
    }

    // --- units
    for (const v of this.cars) if (v.active && v.driver === 'cop' && !v.wrecked) this.driveCar(v, dt);
    for (const c of this.cops) if (c.active) this.updateCop(c, dt);

    // --- busted check
    if (stars > 0 && p.alive && g.state === 'playing') {
      let near = false;
      for (const c of this.cops) {
        if (c.active && c.alive && Math.hypot(c.x - p.x, c.z - p.z) < 1.9) { near = true; break; }
      }
      const slow = p.inVehicle ? Math.abs(p.inVehicle.speed) < 3 : true;
      if (near && slow && this.graceT <= 0) {
        this.arrestT += dt;
        g.hud?.setArrest(this.arrestT / 2.0);
        if (this.arrestT >= 2.0) {
          this.arrestT = 0;
          g.hud?.setArrest(0);
          g.onBusted();
        }
      } else {
        this.arrestT = Math.max(0, this.arrestT - dt * 1.5);
        g.hud?.setArrest(this.arrestT / 2.0);
      }
    }
  }

  maintainUnits() {
    const g = this.game, p = g.player;
    const stars = this.wanted;
    const wantCars = CARS_BY_STARS[stars];
    const wantCops = COPS_BY_STARS[stars];
    let aliveCars = 0, aliveCops = 0;
    for (const v of [...this.cars]) {
      if (!v.active) continue;
      const d2 = dist2(v.x, v.z, p.x, p.z);
      if (v.driver === 'cop' && !v.wrecked) aliveCars++;
      // recycle units no longer needed or far away
      if (stars === 0 || d2 > 260 * 260) {
        if (v.driver !== 'player' && !this.inView(v.x, v.z) && (stars === 0 ? d2 > 45 * 45 : true)) this._releaseCar(v);
      } else if (v.wrecked === false && v.driver === 'cop' && d2 > 230 * 230) this._releaseCar(v);
    }
    for (const c of this.cops) {
      if (!c.active) continue;
      const d2 = dist2(c.x, c.z, p.x, p.z);
      if (c.alive) aliveCops++;
      if (!c.alive && c.deadT > 12) c.despawn();
      else if (stars === 0 && !this.inView(c.x, c.z)) c.despawn();
      else if (d2 > 190 * 190 && !this.inView(c.x, c.z)) c.despawn();
    }
    // count traffic police commandeered cars as units
    if (stars > 0) {
      if (aliveCars < Math.ceil(wantCars)) this.spawnCar();
      if (aliveCops < wantCops) this.spawnCop();
    }
  }

  spawnCar() {
    const g = this.game, lay = g.layout, p = g.player;
    const v = this.cars.find((c) => !c.active);
    if (!v) return;
    for (let tries = 0; tries < 20; tries++) {
      const n = pick(lay.nodes);
      const d = Math.floor(Math.random() * 4);
      const m = lay.neighbor(n, d);
      if (!m) continue;
      const t = rand(0.2, 0.8);
      const x = n.x + (m.x - n.x) * t + (d % 2 ? 3.5 : 0), z = n.z + (m.z - n.z) * t + (d % 2 ? 0 : 3.5);
      const d2 = dist2(x, z, p.x, p.z);
      if (d2 < 85 * 85 || d2 > 170 * 170) continue;
      if (this.inView(x, z)) continue;
      v.setActive(true);
      v.resetState();
      v.setKinematic(false);
      v.driver = 'cop';
      v.stolen = false;
      v.place(x, z, Math.atan2(DIRS[(d + 2) % 4][0], DIRS[(d + 2) % 4][1]));
      v.siren = true;
      v.body.setLinearDamping(0.05);
      this.initCarAI(v);
      return;
    }
  }

  initCarAI(v) {
    v.ai = { path: null, pi: 0, repathT: 0, stuckT: 0, reverseT: 0, mode: 'chase', idleT: 0, ram: 0 };
  }

  commandeer(v) {
    v.aiData = null;
    v.setKinematic(false);
    v.driver = 'cop';
    v.role = 'police';
    v.body.setLinearDamping(0.05);
    v.siren = true;
    v.body.setLinvel({ x: v.vx, y: 0, z: v.vz }, true);
    // pooled by TrafficManager: keep flagged so they get recycled when abandoned
    v.stolen = true;
    this.initCarAI(v);
    if (!this.cars.includes(v)) this.cars.push(v);
  }

  _releaseCar(v) {
    if (v.pooled && v.role === 'police' && !this.game.traffic.pool.includes(v)) {
      v.setActive(false);
      v.resetState();
      v.siren = false;
      v.driver = null;
    } else if (this.game.traffic.pool.includes(v)) {
      this.cars.splice(this.cars.indexOf(v), 1);
      v.role = 'traffic';
      this.game.traffic.recycle(v);
    }
  }

  spawnCop(swat = this.wanted >= 4 && Math.random() < 0.6) {
    const g = this.game, lay = g.layout, p = g.player;
    const c = this.cops.find((x) => !x.active);
    if (!c) return;
    for (let tries = 0; tries < 14; tries++) {
      const ring = pick(lay.rings);
      lay.ringPoint(ring, Math.random() * ring.P, _tmp);
      const d2 = dist2(_tmp.x, _tmp.z, p.x, p.z);
      if (d2 < 48 * 48 || d2 > 110 * 110) continue;
      if (this.inView(_tmp.x, _tmp.z)) continue;
      this.initCop(c, _tmp.x, _tmp.z, swat);
      return;
    }
  }

  spawnCopAt(x, z) {
    const c = this.cops.find((q) => !q.active);
    if (!c) return;
    this.initCop(c, x, z, false);
  }

  initCop(c, x, z, swat) {
    c.model.setOutfit(swat ? SWAT_OUTFIT : COP_OUTFIT);
    c.swat = swat;
    c.maxHealth = swat ? 130 : 70;
    c.spawn(x, z, 0);
    c.model.setWeapon(swat ? 'smg' : 'pistol');
    c.state = 'approach';
    c.fireT = rand(0.4, 1.0);
    c.stuckT = 0;
    c.detour = 0;
    c.lastX = x; c.lastZ = z;
    c.aimPose = false;
  }

  // ---- police cars ------------------------------------------------------------------------------------------
  driveCar(v, dt) {
    const g = this.game, p = g.player, lay = g.layout;
    const ai = v.ai;
    if (!ai) { this.initCarAI(v); return; }
    const stars = Math.max(1, this.wanted);
    const T = v.type;
    const tx0 = this.seenNow || this.wanted === 0 ? p.x : this.lastKnown.x;
    const tz0 = this.seenNow || this.wanted === 0 ? p.z : this.lastKnown.z;
    const dToTarget = Math.hypot(tx0 - v.x, tz0 - v.z);
    const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    const c = v.controls;

    // wanted dropped to zero: just coast to a stop
    if (this.wanted === 0) {
      c.throttle = 0; c.brake = 0.7; c.steer = 0; v.siren = false;
      return;
    }
    v.siren = stars >= 2 || this.seenNow;

    // stuck handling (reverse out)
    if (ai.reverseT > 0) {
      ai.reverseT -= dt;
      c.throttle = 0; c.brake = 1; c.steer = -ai.revSteer;
      return;
    }
    const spd = Math.abs(v.speed);
    if (spd < 1.2 && ai.mode !== 'idle') ai.stuckT += dt; else ai.stuckT = Math.max(0, ai.stuckT - dt * 2);
    if (ai.stuckT > 1.6) {
      ai.stuckT = 0;
      ai.reverseT = 1.1;
      ai.revSteer = Math.random() < 0.5 ? 1 : -1;
    }

    // on-foot player close: stop and deploy officers
    if (!p.inVehicle && dToTarget < 15 && this.seenNow && stars >= 1) {
      c.throttle = 0; c.brake = 1; c.steer = 0;
      ai.idleT += dt;
      if (ai.idleT > 0.8 && !ai.deployed && this.activeCops.length < COPS_BY_STARS[stars] + 1) {
        ai.deployed = true;
        const sy2 = Math.sin(v.yaw), cy2 = Math.cos(v.yaw);
        this.spawnCopAt(v.x + cy2 * 1.8, v.z - sy2 * 1.8);
      }
      return;
    }
    ai.idleT = 0; ai.deployed = false; ai.mode = 'chase';

    // waypoint selection
    let wx = tx0, wz = tz0;
    const direct = dToTarget < 50 && g.physics.lineOfSight(v.x, 1.0, v.z, tx0, 1.0, tz0);
    if (!direct) {
      ai.repathT -= dt;
      if (!ai.path || ai.repathT <= 0) {
        ai.repathT = 1.5;
        ai.path = this.graphPath(lay.nearestNode(v.x, v.z), lay.nearestNode(tx0, tz0));
        ai.pi = 0;
        // skip nodes behind us
        while (ai.pi < ai.path.length - 1) {
          const n = ai.path[ai.pi];
          const f = (n.x - v.x) * sy + (n.z - v.z) * cy;
          if (Math.hypot(n.x - v.x, n.z - v.z) < 12 || f < -4) ai.pi++; else break;
        }
      }
      const n = ai.path[Math.min(ai.pi, ai.path.length - 1)];
      wx = n.x; wz = n.z;
      if (Math.hypot(wx - v.x, wz - v.z) < 13 && ai.pi < ai.path.length - 1) ai.pi++;
    } else ai.path = null;

    const want = Math.atan2(wx - v.x, wz - v.z);
    const diff = angleDiff(v.yaw, want);
    const maxSp = T.maxSpeed * SPEED_FRAC[stars] * (this.seenNow ? 1 : 0.8);
    let desired = maxSp * clamp(1 - Math.abs(diff) / 1.9, 0.22, 1);
    if (dToTarget < 12 && p.inVehicle) desired = maxSp;
    c.steer = clamp(-diff * 1.9, -1, 1);
    if (v.speed > desired + 2.5) { c.throttle = 0; c.brake = clamp((v.speed - desired) / 12, 0.2, 1); }
    else { c.throttle = v.speed < desired ? 1 : 0.3; c.brake = 0; }
    c.handbrake = false;
  }

  // ---- foot officers ---------------------------------------------------------------------------------------------
  updateCop(c, dt) {
    const g = this.game, p = g.player;
    if (!c.alive) {
      c.deadT += dt;
      c.animate(dt, g.camera.position, g.drawDistanceSq * 0.6);
      return;
    }
    c.cd -= dt;
    c.fireT -= dt;
    const stars = this.wanted;
    const dx = p.x - c.x, dz = p.z - c.z;
    const d = Math.hypot(dx, dz);
    const sees = this.canSee(c, p.x, p.z, 55);
    const wantsToShoot = stars >= 2 || (stars >= 1 && p.alive && g.combat.lastShotT > g.time - 6);
    c.aimPose = false;
    c.speed = 0;
    if (!p.alive || stars === 0) {
      c.state = 'idle';
    } else if (sees && d < (c.swat ? 24 : 19) && wantsToShoot) {
      // stand and shoot
      c.state = 'shoot';
      c.faceTo(p.x, p.z, 12, dt);
      c.aimPose = true;
      if (c.fireT <= 0) {
        const burst = c.swat ? 0.28 : 0.9;
        c.fireT = burst + rand(0, 0.4);
        const w = c.swat ? { dmg: 5, acc: 0.42 } : { dmg: 7, acc: 0.38 };
        const moving = p.inVehicle ? Math.abs(p.inVehicle.speed) > 8 : p.speedNow > 3;
        const hit = Math.random() < w.acc * (moving ? 0.5 : 1) * clamp(1.1 - d / 30, 0.3, 1);
        g.combat.addTracer(c.x + Math.sin(c.yaw) * 0.6, 1.4, c.z + Math.cos(c.yaw) * 0.6, p.x + (hit ? 0 : rand(-1.5, 1.5)), 1.1, p.z + (hit ? 0 : rand(-1.5, 1.5)));
        g.audio.gunshot(c.swat ? 'smg' : 'pistol', g.camera.position.distanceTo(c.model.group.position), c.model.group.position);
        if (hit) p.takeDamage(w.dmg * (stars >= 4 ? 1.3 : 1), 'cop', c.x, c.z);
      }
    } else {
      // approach target (player if seen else last known)
      c.state = 'approach';
      const tx = sees || stars === 0 ? p.x : this.lastKnown.x;
      const tz = sees || stars === 0 ? p.z : this.lastKnown.z;
      const tdx = tx - c.x, tdz = tz - c.z;
      const td = Math.hypot(tdx, tdz);
      if (td > 1.2) {
        const sp = (stars >= 4 ? 6.2 : 5.2) * (sees ? 1 : 0.8);
        let hx = tdx / td, hz = tdz / td;
        const lay = g.layout;
        if (c.detour > 0) {
          c.detour -= dt;
          const a = c.detourDir * 1.4;
          const cs = Math.cos(a), sn = Math.sin(a);
          const nx = hx * cs - hz * sn, nz = hx * sn + hz * cs;
          hx = nx; hz = nz;
        } else if (lay.insideBuilding(c.x + hx * 1.8, c.z + hz * 1.8, 0.5)) {
          for (let k = 1; k <= 4; k++) {
            const a = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.55;
            const cs = Math.cos(a), sn = Math.sin(a);
            const nx = hx * cs - hz * sn, nz = hx * sn + hz * cs;
            if (!lay.insideBuilding(c.x + nx * 1.8, c.z + nz * 1.8, 0.5)) { hx = nx; hz = nz; break; }
          }
        }
        c.speed = sp;
        c.move(hx * sp * dt, hz * sp * dt);
        c.yaw = Math.atan2(hx, hz);
        // stuck detection
        c.stuckT += dt;
        if (c.stuckT > 1.5) {
          if (Math.hypot(c.x - c.lastX, c.z - c.lastZ) < 1.2) { c.detour = 1.6; c.detourDir = Math.random() < 0.5 ? 1 : -1; }
          c.lastX = c.x; c.lastZ = c.z; c.stuckT = 0;
        }
      }
    }
    // keep player and cops from overlapping
    c.animate(dt, g.camera.position, g.drawDistanceSq * 0.6);
  }

  dispose() {}
}
export const _w = wrapAngle;
export const _rs = RAY_STATIC;
