import { VEHICLE_TYPES } from '../vehicles/VehicleTypes.js';
import { Pedestrian } from '../ai/Pedestrian.js';
import { ARMY_OUTFIT, SWAT_OUTFIT } from '../player/CharacterRig.js';
import { DISPATCH, MAX_WANTED } from './Dispatch.js';
import { RoadblockManager } from './Roadblocks.js';
import { PoliceHelicopter } from './PoliceHelicopter.js';
import { computePursuitTarget, pickFootSearchPoint, pickSearchNode } from './PursuitTactics.js';
import { clamp, dist2, rand, pick, angleDiff } from '../utils/math.js';
import { DIRS } from '../world/CityLayout.js';
import { SWIM_DEPTH } from '../world/Waterways.js';
import { BYWAYS } from '../world/CoastRoad.js';
import * as THREE from 'three';

// Barricade crews (two at a roadblock, four at an army checkpoint) sit outside the pursuit budget.
const COP_POOL = DISPATCH[MAX_WANTED].officers + 2 + 6;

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
const _target = { x: 0, z: 0, mode: 'lead' };

const COP_OUTFIT = {
  id: 'police',
  skin: 0xe0ac86, hair: 0x2b1d14, shirt: 0x24509e, pants: 0x151c2e, shoes: 0x111111,
  hat: 'cap', hatColor: 0x151c2e, style: 'police', backpack: false, build: [1.03, 1.02],
};
const UNITS = {
  police: { outfit: COP_OUTFIT, weapon: 'pistol', hp: 70, range: 19, delay: 0.9, damage: 7, accuracy: 0.38, speed: 5.2 },
  swat: { outfit: SWAT_OUTFIT, weapon: 'smg', hp: 130, range: 24, delay: 0.28, damage: 6.5, accuracy: 0.42, speed: 6.2 },
  army: { outfit: ARMY_OUTFIT, weapon: 'rifle', hp: 160, range: 32, delay: 0.38, damage: 9, accuracy: 0.48, speed: 6.6 },
};

/** Six-star wanted system, pursuit vehicles and foot officers. */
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
    this.lostT = 0;
    this.searching = false;
    this.roadblocks = new RoadblockManager(game, this);
    this.heli = new PoliceHelicopter(game, this);
  }

  init() {
    // One spare of each type keeps dispatch working when a unit is stolen.
    for (const type of Object.keys(DISPATCH[MAX_WANTED].fleet)) {
      const count = Math.max(...DISPATCH.map(tier => tier.fleet[type] || 0));
      for (let i = 0; i <= count; i++) {
        const v = this.game.vehicles.create(type, VEHICLE_TYPES[type].colors[0], 'police');
        v.pooled = true;
        v.setActive(false);
        this.cars.push(v);
      }
    }
    for (let i = 0; i < COP_POOL; i++) {
      const p = new Pedestrian(this.game, 'cop', COP_OUTFIT);
      p.maxHealth = 70;
      p.model.setWeapon('pistol');
      this.cops.push(p);
    }
  }

  reset() {
    this.pendingReport=null;
    this.wanted = 0;
    this._seeCache.clear();
    this.seenNow = false;
    this.spawnT = 0;
    this.sirenDist = -1;
    this.sirenVehicle = null;
    this.evadeT = 0;
    this.arrestT = 0;
    this.lostT = 0;
    this.searching = false;
    this.roadblocks.reset();
    this.heli.reset();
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
  observation(kind, x, z, type) {
    const g=this.game;
    if(kind==='none')return {direct:true,seen:true};
    const audible=type==='explosion'?56:type==='gunfire'?34:type==='hit_vehicle'?12:0;
    let heard=null;
    const sense=(a,range,direct)=>{
      if(!a.active || a.alive===false || a.wrecked)return;
      const d=dist2(a.x,a.z,x,z);
      if(d<range**2 && g.physics.lineOfSight(a.x,1.52,a.z,x,1.3,z))return {seen:true,direct};
      if(d<audible**2 && !heard)heard={seen:false,direct};
    };
    for (const a of this.cops){const hit=sense(a,80,true);if(hit)return hit;}
    for (const a of this.cars)if(a.driver==='cop'){const hit=sense(a,90,true);if(hit)return hit;}
    for (const a of g.traffic.pool)if(a.typeId==='police'&&a.driver==='npc'){
      const hit=sense(a,90,true);if(hit)return hit;
    }
    if(kind==='any'||audible)for(const a of g.peds.pool){
      const hit=sense(a,28,false);if(hit)return hit;
    }
    return heard;
  }

  witnessed(kind,x,z){return !!this.observation(kind,x,z);}

  reportCrime(type,x,z) {
    const c=CRIMES[type],g=this.game;
    if (!c || g.state!=='playing')return;
    g.economy.stats.crimes++;
    const obs=this.observation(c.witness,x,z,type);
    if(!obs)return;
    const v=g.player.inVehicle;
    const report={c,x,z,at:g.time+(obs.direct?0:1.6),description:!obs.seen?'Noise only':
      v?('#'+Number(v.color).toString(16).padStart(6,'0')+' '+v.type.name):'On foot'};
    if(obs.direct){this.pendingReport=null;this.acceptReport(report);}
    else if(!this.pendingReport||c.min>this.pendingReport.c.min){
      this.pendingReport=report;
      g.hud?.toast?.('Witness calling · '+report.description,'warn',1500);
    }
  }

  acceptReport({c,x,z,description}){
    this.lastCrimeT=this.game.time;
    this.setWanted(Math.max(this.wanted,c.min)+(this.wanted>=c.min?c.add:0));
    Object.assign(this.lastKnown,{x,z,description});
    this.evadeT=0;
  }

  get searchRadius(){return 12+36*Math.max(0,1-this.evadeT/(10+5*this.wanted));}

  setWanted(n) {
    if(n<=0)this.pendingReport=null;
    n = clamp(Math.round(n), 0, MAX_WANTED);
    if (n === this.wanted) return;
    const up = n > this.wanted;
    this.wanted = n;
    this.spawnT = 0;
    this.evadeT = 0;
    this.arrestT = 0;
    const g = this.game;
    if (up) {
      this.lastKnown.x = g.player.x;
      this.lastKnown.z = g.player.z;
      g.audio.wantedUp();
      const response = n === 6 ? ' · Army, tanks, checkpoints and gunship deployed'
        : n === 5 ? ' · Armored pursuit intensified'
        : n === 4 ? ' · SWAT and helicopter deployed'
        : n === 3 ? ' · Roadblocks and spike strips ahead'
        : '';
      g.hud?.toast(`Wanted level ${n} ★${response}`, 'warn', 2200);
    } else {
      g.audio.wantedDown();
      if (n === 0) {
        this.lostT = 0;
        this.searching = false;
        g.hud?.toast('Wanted level cleared — you lost the police', 'good', 2600);
      }
    }
    g.hud?.setWanted(n, false);
    g.events.emit('wanted', n);
  }

  onPlayerHonk() { /* honking can distract but is not a crime */ }

  // ---- AI helpers ------------------------------------------------------------------------------------
  canSee(unit, x, z, range) {
    const g = this.game;
    if (g.player.diveDepth > .8) return false;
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
    if(this.pendingReport && g.time>=this.pendingReport.at){
      this.acceptReport(this.pendingReport);
      this.pendingReport=null;
    }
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
          if (!v.active || v.wrecked || v.driver !== 'cop' || !DISPATCH[stars].fleet[v.typeId]) continue;
          if (this.canSee(v, p.x, p.z, 70)) { seen = true; break; }
        }
      }
      if (!seen && this.heli.sees(p)) seen = true;
    }
    for (const v of g.vehicles.list) {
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
        this.lastKnown.description = p.inVehicle?.type.name || 'On foot';
        this.evadeT = 0;
        this.lostT = 0;
        this.searching = false;
      } else {
        this.evadeT += dt;
        this.lostT += dt;
        if(!this.searching)g.hud?.toast?.('Police search · '+(this.lastKnown.description||'Last sighting'),'warn',2400);
        this.searching = true;
        if (this.evadeT >= need) this.setWanted(stars - 1);
      }
      g.hud?.setWanted(this.wanted, seen, this.evadeT / need);
    } else {
      this.lostT = 0;
      this.searching = false;
    }

    // --- spawning
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this.spawnT = this.wanted >= 4 ? 0.8 : 1.1;
      this.maintainUnits();
    }

    // --- roadblocks, air support & ground units
    this.roadblocks.update(dt);
    this.heli.update(dt);
    let carSlot = 0;
    for (const v of this.cars) if (v.active && v.driver === 'cop' && !v.wrecked) this.driveCar(v, dt, carSlot++);
    let copSlot = 0;
    for (const c of this.cops) if (c.active) this.updateCop(c, dt, copSlot++);

    // --- busted check
    if (stars > 0 && p.alive && g.state === 'playing') {
      let near = false;
      for (const c of this.cops) {
        if (c.active && c.alive && Math.hypot(c.x - p.x, c.z - p.z) < 1.9) { near = true; break; }
      }
      const slow = p.inVehicle ? Math.abs(p.inVehicle.speed) < 3 : true;
      if (near && slow && this.graceT <= 0 && !g.cheats?.god && !(p.diveDepth > .8)) {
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
    const { fleet, officers, unit } = DISPATCH[stars];
    const active = { police: 0, swat: 0, tank: 0 };
    let aliveCops = 0;
    for (const v of [...this.cars]) {
      if (!v.active || v.driver === 'player') continue;
      const d2 = dist2(v.x, v.z, p.x, p.z);
      const pursuing = v.driver === 'cop' && !v.wrecked;
      const surplus = pursuing && active[v.typeId] >= (fleet[v.typeId] || 0);
      if ((d2 > 230 ** 2 || surplus || (!pursuing && d2 > 55 ** 2)) && !this.inView(v.x, v.z)) {
        this._releaseCar(v);
      } else if (pursuing) active[v.typeId]++;
    }
    for (const c of this.cops) {
      if (!c.active) continue;
      const d2 = dist2(c.x, c.z, p.x, p.z);
      if (!c.alive && c.deadT > 12) { c.post = null; c.despawn(); }
      else if (c.post) {
        if (!stars && !this.inView(c.x, c.z)) { c.post = null; c.despawn(); }
      } else if ((!stars || d2 > 190 ** 2 || (c.alive && (c.unit !== unit || aliveCops >= officers))) && !this.inView(c.x, c.z)) c.despawn();
      else if (c.alive) aliveCops++;
    }
    for (const [type, count] of Object.entries(fleet)) {
      if (active[type] < count && this.spawnCar(type)) break;
    }
    if (aliveCops < officers) this.spawnCop();
  }

  spawnCar(type = Object.keys(DISPATCH[this.wanted].fleet)[0]) {
    const g = this.game, lay = g.layout, p = g.player;
    const v = this.cars.find(c => !c.active && c.typeId === type && !g.traffic.pool.includes(c));
    if (!v) return false;
    const nearby = lay.nodes.filter(n => dist2(n.x, n.z, p.x, p.z) < 215 ** 2);
    for (let tries = 0; nearby.length && tries < 36; tries++) {
      const n = pick(nearby);
      const d = Math.floor(Math.random() * 4);
      const m = lay.neighbor(n, d);
      if (!m) continue;
      const a = lay.exitPoint(n, d), b = lay.entryPoint(m, d);
      const t = rand(0.2, 0.8);
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      const d2 = dist2(x, z, p.x, p.z);
      if (d2 < 85 * 85 || d2 > 170 * 170) continue;
      if (this.inView(x, z)) continue;
      if (g.vehicles.list.some(o => o.active && dist2(o.x, o.z, x, z) < 8 ** 2)) continue;
      this.deployVehicle(v, x, z, Math.atan2(DIRS[d][0], DIRS[d][1]));
      return true;
    }
    const spot = this.bywaySpawn(85, 170, false);
    if (!spot) return false;
    this.deployVehicle(v, spot.x, spot.z, spot.yaw);
    return true;
  }

  // The coast and outer riverbanks extend beyond the downtown street grid.
  bywaySpawn(min, max, onFoot) {
    const g = this.game, p = g.player;
    const spots = [];
    for (const road of BYWAYS) {
      for (let i = 1; i < road.length; i++) {
        const { x, z } = road[i];
        const d = dist2(x, z, p.x, p.z);
        if (d < min * min || d > max * max || this.inView(x, z)) continue;
        if (g.vehicles.list.some(v => v.active && dist2(v.x, v.z, x, z) < 8 ** 2)) continue;
        const dx = x - road[i - 1].x, dz = z - road[i - 1].z;
        const reverse = dx * (p.x - x) + dz * (p.z - z) < 0;
        const yaw = Math.atan2(dx, dz) + (reverse ? Math.PI : 0);
        const offset = onFoot ? 5.5 : 2.8;
        spots.push({ x: x - Math.cos(yaw) * offset, z: z + Math.sin(yaw) * offset, yaw });
      }
    }
    return pick(spots);
  }

  deployVehicle(v, x, z, yaw) {
    this._seeCache.delete(v);
    v.setActive(true);
    v.resetState();
    v.setKinematic(false);
    v.driver = 'cop';
    v.place(x, z, yaw);
    v.siren = !!v.type.sirenMount;
    v.body.setLinearDamping(0.05);
    this.initCarAI(v);
  }

  initCarAI(v) {
    if (v.turret) {
      v.turret.rotation.y = 0;
      v.nextShell = this.game.time + 2;
    }
    v.ai = {
      path: null, pi: 0, repathT: 0, stuckT: 0, reverseT: 0, mode: 'chase', idleT: 0, ram: 0,
      searchPt: null, searchT: 0, searchStep: 0,
    };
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

  spawnCop() {
    const g = this.game, lay = g.layout, p = g.player;
    const c = this.cops.find((x) => !x.active);
    if (!c) return;
    const nearby = lay.rings.filter(r => r.x0 < p.x + 110 && r.x1 > p.x - 110 && r.z0 < p.z + 110 && r.z1 > p.z - 110);
    for (let tries = 0; nearby.length && tries < 30; tries++) {
      const ring = pick(nearby);
      lay.ringPoint(ring, Math.random() * ring.P, _tmp);
      const d2 = dist2(_tmp.x, _tmp.z, p.x, p.z);
      if (d2 < 48 * 48 || d2 > 110 * 110) continue;
      if (this.inView(_tmp.x, _tmp.z)) continue;
      this.initCop(c, _tmp.x, _tmp.z);
      return;
    }
    const spot = this.bywaySpawn(48, 110, true);
    if (spot) this.initCop(c, spot.x, spot.z);
  }

  spawnCopAt(x, z, unit) {
    const c = this.cops.find((q) => !q.active);
    if (!c) return null;
    this.initCop(c, x, z, unit);
    return c;
  }

  initCop(c, x, z, unit = DISPATCH[this.wanted].unit) {
    const spec = UNITS[unit];
    this._seeCache.delete(c);
    c.model.setOutfit(spec.outfit);
    c.unit = unit;
    c.maxHealth = spec.hp;
    c.spawn(x, z, 0);
    c.model.setWeapon(spec.weapon);
    c.state = 'approach';
    c.fireT = rand(0.4, 1.0);
    c.stuckT = 0;
    c.detour = 0;
    c.lastX = x; c.lastZ = z;
    c.aimPose = false;
    c.post = null;
    c.searchPt = null;
    c.searchT = 0;
    c.searchStep = 0;
  }

  // ---- police cars ------------------------------------------------------------------------------------------
  driveCar(v, dt, roleIndex = 0) {
    const g = this.game, p = g.player, lay = g.layout;
    const ai = v.ai;
    if (!ai) { this.initCarAI(v); return; }
    const stars = Math.max(1, this.wanted);
    const T = v.type;
    const seen = this.seenNow || this.wanted === 0;
    const maxSp = T.maxSpeed * DISPATCH[stars].speed * (this.seenNow ? 1 : 0.78);
    if (seen) {
      ai.searchPt = null;
      ai.searchT = 0;
      ai.searchStep = 0;
    } else {
      ai.searchT -= dt;
      if (!ai.searchPt) {
        ai.searchPt = { x: this.lastKnown.x, z: this.lastKnown.z };
        ai.searchT = 8;
      } else if (Math.hypot(ai.searchPt.x - v.x, ai.searchPt.z - v.z) < 22 || ai.searchT <= 0) {
        ai.searchStep++;
        ai.searchPt = pickSearchNode(lay, this.lastKnown, roleIndex, ai.searchStep);
        ai.searchT = 10;
      }
    }
    computePursuitTarget(_target, {
      roleIndex, stars, seen, player: p, vehicle: v,
      lastKnown: this.lastKnown, searchPoint: ai.searchPt, maxSpeed: maxSp,
    });
    const tx0 = _target.x, tz0 = _target.z;
    const dToTarget = Math.hypot(tx0 - v.x, tz0 - v.z);
    const dToPlayer = Math.hypot(p.x - v.x, p.z - v.z);
    const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    const c = v.controls;

    // Stand down while in view when this vehicle's tier is no longer active.
    if (!DISPATCH[this.wanted].fleet[v.typeId]) {
      c.throttle = c.brake = c.steer = 0; c.handbrake = true; v.siren = false;
      return;
    }
    c.handbrake = false;
    v.siren = !!T.sirenMount && (stars >= 2 || this.seenNow);
    if (v.turret) g.combat.trackTankTarget(v, this.seenNow ? p.x : this.lastKnown.x, this.seenNow ? p.z : this.lastKnown.z, dt);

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
    if (!p.inVehicle && dToPlayer < 15 && this.seenNow && stars >= 1) {
      c.throttle = c.brake = c.steer = 0; c.handbrake = true;
      ai.stuckT = 0;
      ai.idleT += dt;
      if (ai.idleT > 0.8 && !ai.deployed && this.activeCops.length < DISPATCH[stars].officers + 1) {
        ai.deployed = true;
        const offset = T.size[0] / 2 + 0.85;
        this.spawnCopAt(v.x + cy * offset, v.z - sy * offset);
      }
      return;
    }
    ai.idleT = 0; ai.deployed = false; ai.mode = _target.mode;

    // waypoint selection
    let wx = tx0, wz = tz0;
    const node = lay.nearestNode(tx0, tz0);
    const outlying = dist2(node.x, node.z, tx0, tz0) > 60 ** 2;
    const direct = (dToTarget < 50 || outlying) && g.physics.lineOfSight(v.x, 1.0, v.z, tx0, 1.0, tz0);
    if (!direct) {
      ai.repathT -= dt;
      if (!ai.path || ai.repathT <= 0) {
        ai.repathT = 1.5;
        ai.path = this.graphPath(lay.nearestNode(v.x, v.z), node);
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
    let desired = maxSp * clamp(1 - Math.abs(diff) / 1.9, 0.22, 1);
    if (dToPlayer < 12 && p.inVehicle && this.seenNow) desired = maxSp;
    c.steer = clamp(-diff * 1.9, -1, 1);
    if (v.speed > desired + 2.5) { c.throttle = 0; c.brake = clamp((v.speed - desired) / 12, 0.2, 1); }
    else { c.throttle = v.speed < desired ? 1 : 0.3; c.brake = 0; }
    c.handbrake = false;
  }

  // ---- foot officers ---------------------------------------------------------------------------------------------
  updateCop(c, dt, copIndex = 0) {
    const g = this.game, p = g.player;
    if (!c.alive) {
      c.deadT += dt;
      c.animate(dt, g.camera.position, g.drawDistanceSq * 0.6);
      return;
    }
    c.cd -= dt;
    c.fireT -= dt;
    const stars = this.wanted;
    const spec = UNITS[c.unit];
    const dx = p.x - c.x, dz = p.z - c.z;
    const d = Math.hypot(dx, dz);
    const sees = this.canSee(c, p.x, p.z, 55);
    const wantsToShoot = (stars >= 2 || (stars >= 1 && g.combat.lastShotT > g.time - 6))
      && g.layout.waterDepthAt(c.x, c.z) < SWIM_DEPTH;
    c.aimPose = false;
    c.speed = 0;
    if (g.state === 'dead' && g.deathKind === 'busted' && d < 18) {
      // Arresting officers keep their weapons trained on the surrendered player.
      c.state = 'arrest';
      c.faceTo(p.x, p.z, 10, dt);
      c.aimPose = true;
    } else if (!p.alive || stars === 0) {
      c.state = 'idle';
    } else if (sees && d < spec.range && wantsToShoot) {
      // stand and shoot
      c.state = 'shoot';
      c.faceTo(p.x, p.z, 12, dt);
      c.aimPose = true;
      if (c.fireT <= 0) {
        c.fireT = spec.delay + rand(0, 0.4);
        const moving = p.inVehicle ? Math.abs(p.inVehicle.speed) > 8 : p.speedNow > 3;
        const hit = Math.random() < spec.accuracy * (moving ? 0.5 : 1) * clamp(1.1 - d / 30, 0.3, 1);
        g.combat.addTracer(c.x + Math.sin(c.yaw) * 0.6, 1.4, c.z + Math.cos(c.yaw) * 0.6, p.x + (hit ? 0 : rand(-1.5, 1.5)), 1.1, p.z + (hit ? 0 : rand(-1.5, 1.5)));
        g.audio.gunshot(spec.weapon, g.camera.position.distanceTo(c.model.group.position), c.model.group.position);
        if (hit) {
          if (p.inVehicle?.typeId === 'tank' || p.inVehicle?.typeId === 'swat') p.inVehicle.damage(spec.damage * 0.5, 'cop');
          else p.takeDamage(spec.damage, 'cop', c.x, c.z);
        }
      }
    } else {
      // Posted officers hold their barricade until the player approaches or enters sight.
      let tx, tz;
      if (c.post && !sees && d > 34) {
        c.state = 'post';
        tx = c.post.x; tz = c.post.z;
      } else if (sees) {
        c.state = 'approach';
        c.searchPt = null;
        c.searchStep = 0;
        tx = p.x; tz = p.z;
      } else {
        c.state = 'search';
        c.searchT -= dt;
        if (!c.searchPt) {
          c.searchPt = { x: this.lastKnown.x, z: this.lastKnown.z };
          c.searchT = 6;
        } else if (Math.hypot(c.searchPt.x - c.x, c.searchPt.z - c.z) < 6 || c.searchT <= 0) {
          c.searchStep++;
          c.searchPt = pickFootSearchPoint(g.layout, this.lastKnown, copIndex, c.searchStep);
          c.searchT = 7;
        }
        tx = c.searchPt.x; tz = c.searchPt.z;
      }
      const tdx = tx - c.x, tdz = tz - c.z;
      const td = Math.hypot(tdx, tdz);
      if (td > 1.2) {
        const sp = spec.speed * (sees ? 1 : 0.78);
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

  dispose() {
    this.roadblocks.reset();
    this.heli.reset();
  }
}
