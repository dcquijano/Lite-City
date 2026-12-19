import { conditionOf, restoreCondition } from './Condition.js';
import { inBounds } from '../world/CityLayout.js';
import * as THREE from 'three';
import { Vehicle } from './Vehicle.js';
import { VEHICLE_TYPES } from './VehicleTypes.js';
import { CockpitRig } from './CockpitRig.js';
import { loadSedanTemplate } from './SedanModel.js';
import { clamp, damp, pick, rand } from '../utils/math.js';
import { Emitter } from '../core/Emitter.js';
import { settings } from '../core/Settings.js';
import { bindingLabel } from '../core/Input.js';
import { RAY_STATIC } from '../physics/PhysicsWorld.js';

/** Owns every vehicle in the world and the player's enter/exit/driving logic. */
export class VehicleManager extends Emitter {
  constructor(game) {
    super();
    this.game = game;
    this.list = [];
    this.lastImpactSource = null;
    this.steerIn = 0;
    this.hornT = 0;
    this.ownedRecords = [];
    this.cockpit = new CockpitRig(game);
    this.transition = null; // animated door entry/exit sequence state
    loadSedanTemplate();

    // Small pool of real vehicle lights (2 headlights SpotLights + 1 siren PointLight on Medium/High)
    this.headSpots = [];
    for (let i = 0; i < 2; i++) {
      const sp = new THREE.SpotLight(0xfff1cf, 0, 42, Math.PI * 0.28, 0.55, 1.6);
      sp.visible = false;
      game.scene.add(sp);
      game.scene.add(sp.target);
      this.headSpots.push(sp);
    }
    this.sirenLight = new THREE.PointLight(0xff2020, 0, 22, 2);
    this.sirenLight.visible = false;
    game.scene.add(this.sirenLight);
  }

  create(typeId, color, role = 'parked') {
    const v = new Vehicle(this.game, typeId, color, role);
    this.list.push(v);
    return v;
  }

  remove(v) {
    const i = this.list.indexOf(v);
    if (i >= 0) this.list.splice(i, 1);
    v.dispose();
  }

  /** Initial ambient vehicles (parked cars, police yard). */
  spawnAmbient() {
    const { layout } = this.game;
    const S = layout.specials;
    const types = ['sedan', 'spider', 'volta', 'summit', 'sports', 'sedan', 'pickup'];
    if (S.parking) {
      const slots = [...S.parking.slots].sort(() => Math.random() - 0.5).slice(0, 9);
      for (const s of slots) {
        const t = pick(types);
        const v = this.create(t, pick(VEHICLE_TYPES[t].colors), 'parked');
        v.place(s.x, s.z, s.yaw + rand(-0.04, 0.04));
        v.body.sleep();
      }
    }
    if (S.police) {
      const fleet = ['swat', 'police', 'police', 'tank'];
      for (const [i, s] of S.police.slots.entries()) {
        const v = this.create(fleet[i] ?? 'police', null, 'parked');
        v.place(s.x, s.z, s.yaw);
        v.body.sleep();
      }
    }
    // An off-duty ambulance is available on the hospital forecourt.
    if (S.hospital) {
      const { x0, z1 } = S.hospital.lot;
      const ambulance = this.create('ambulance', null, 'parked');
      ambulance.place(x0 + 6, z1 - 7, 0);
      ambulance.body.sleep();
    }
    // curb parked cars
    const spots = [];
    for (let k = 0; k < 10; k++) {
      const i = Math.floor(rand(0, 6)), j = Math.floor(rand(0, 6));
      const horizontal = Math.random() < 0.5;
      const n = layout.node(i, j), n2 = horizontal ? layout.node(i + 1, j) : layout.node(i, j + 1);
      if (!n || !n2 || n2.highway) continue;
      const t = rand(0.35, 0.65);
      const x = n.x + (n2.x - n.x) * t, z = n.z + (n2.z - n.z) * t;
      const side = Math.random() < 0.5 ? 1 : -1;
      spots.push(horizontal ? { x, z: z + side * 5.9, yaw: side > 0 ? Math.PI / 2 : -Math.PI / 2 }
        : { x: x + side * 5.9, z, yaw: side > 0 ? 0 : Math.PI });
    }
    for (const s of spots) {
      const t = pick(types);
      const v = this.create(t, pick(VEHICLE_TYPES[t].colors), 'parked');
      v.place(s.x, s.z, s.yaw);
      v.body.sleep();
    }
  }

  // ---- owned vehicles ----------------------------------------------------------------
  freeGarageSlot() {
    const g = this.game.layout.specials.garage;
    for (const s of g.slots) {
      if (!this.list.some((v) => v.active && Math.hypot(v.x - s.x, v.z - s.z) < 3.2)) return s;
    }
    return g.slots[0];
  }

  spawnOwned(rec) {
    if (rec.destroyed) return null;
    const v = this.create(rec.type, rec.color, 'owned');
    v.owned = rec;
    v.health = clamp(rec.health ?? v.maxHealth, 1, v.maxHealth);
    if (typeof rec.fuel === 'number' && Number.isFinite(rec.fuel)) {
      const fuelNorm = clamp(rec.fuel, 0, 1);
      v.drivetrain.fuel = fuelNorm * v.drivetrain.fuelMax;
      v.drivetrain.outOfFuel = v.drivetrain.fuel <= 0.001;
    } else {
      v.drivetrain.fuel = v.drivetrain.fuelMax;
      v.drivetrain.outOfFuel = false;
    }
    if (rec.upgrades) v.applyUpgrades(rec.upgrades);
    restoreCondition(v,rec.condition);
    v.applyDamageTint();
    let x = rec.x, z = rec.z, yaw = rec.yaw;
    if (x == null) {
      const s = this.freeGarageSlot();
      x = s.x; z = s.z; yaw = s.yaw;
    }
    v.place(x, z, yaw);
    v.body.sleep();
    if(rec.underground===true)v.setActive(false);
    rec.live = v;
    return v;
  }

  /** Persist current positions into owned records (call before saving). */
  syncOwnedRecords() {
    for (const r of this.game.economy.vehicles) {
      const v = r.live;
      if (v && v.active && !v.wrecked) {
        r.x = v.x; r.z = v.z; r.yaw = v.yaw; r.health = v.health; r.color = v.color;
        r.fuel = v.fuelPct;
        r.condition = conditionOf(v);
        if (v.upgrades) r.upgrades = { ...v.upgrades };
      }
    }
  }

  // ---- enter / exit ----------------------------------------------------------------------
  nearestEnterable(maxDist = 3.2) {
    const p = this.game.player;
    let best = null, bd = maxDist;
    for (const v of this.list) {
      if (!v.active || v.wrecked || v.role === 'ems') continue;
      const d = v.distTo(p.x, p.z);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  /** Measures available outward door swing angle (radians) before hitting a wall or curb prop. */
  doorClearance(v, side = 1) {
    const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    const hw = v.type.size[0] / 2;
    const ox = v.x + cy * side * hw;
    const oz = v.z - sy * side * hw;
    const dirX = cy * side, dirZ = -sy * side;
    const hit = this.game.physics.raycast(ox, 0.85, oz, dirX, 0, dirZ, 1.35, RAY_STATIC, v.collider);
    if (!hit) return 1.05; // wide open (~60 deg)
    if (hit.t < 0.35) return 0; // wall flush against door
    return clamp((hit.t - 0.22) * 0.95, 0.25, 1.05);
  }

  /** Starts an animated entry sequence (reach handle, swing door, sit, close, start engine). */
  beginEnter(v) {
    const g = this.game, p = g.player;
    if (!v || v.role === 'ems' || p.inVehicle || !p.alive || v.wrecked || v.flooded) return false;
    if (settings.get('reducedMotion') || v.typeId === 'motorcycle' || Math.abs(v.speed) > 1.5 || v.driver) {
      return this.enter(v);
    }
    if (this.transition) {
      this.cancelTransition();
      return false;
    }
    let side = 1;
    let clearance = this.doorClearance(v, 1);
    if (clearance < 0.28) {
      const passClear = this.doorClearance(v, -1);
      if (passClear > clearance) { side = -1; clearance = passClear; }
      else clearance = Math.max(clearance, 0.24);
    }
    const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    const hw = v.type.size[0] / 2 + 0.55;
    this.transition = {
      kind: 'enter',
      vehicle: v,
      side,
      doorKey: side > 0 ? 'fl' : 'fr',
      maxAngle: clearance,
      t: 0,
      dur: 0.78,
      startX: p.x,
      startZ: p.z,
      doorX: v.x + cy * side * hw,
      doorZ: v.z - sy * side * hw,
    };
    return true;
  }

  /** Cancels an active animated entry sequence and closes the door cleanly. */
  cancelTransition() {
    if (!this.transition) return false;
    const tr = this.transition;
    tr.vehicle?.setDoorTarget?.(tr.doorKey, 0);
    this.transition = null;
    this.game.player.enterT = 0;
    return true;
  }

  /** Starts a smooth exit sequence, or exits immediately for emergencies (speed, flood, wreck, reducedMotion). */
  beginExit(immediate = false) {
    const g = this.game, p = g.player, v = p.inVehicle;
    if (!v) return false;
    const emergency = immediate || settings.get('reducedMotion') || v.typeId === 'motorcycle'
      || Math.abs(v.speed) > 2.5 || v.wrecked || v.flooded || v.healthPct < 0.2;
    if (emergency || this.transition?.kind === 'exit') {
      this.cancelTransition();
      return this.exit();
    }
    let side = 1;
    let clearance = this.doorClearance(v, 1);
    if (clearance < 0.28) {
      const passClear = this.doorClearance(v, -1);
      if (passClear > clearance) { side = -1; clearance = passClear; }
    }
    this.transition = {
      kind: 'exit',
      vehicle: v,
      side,
      doorKey: side > 0 ? 'fl' : 'fr',
      maxAngle: Math.max(0.32, clearance),
      t: 0,
      dur: 0.52,
    };
    v.setDoorTarget?.(this.transition.doorKey, this.transition.maxAngle);
    return true;
  }

  _updateTransition(dt) {
    const tr = this.transition;
    if (!tr) return;
    const g = this.game, p = g.player, v = tr.vehicle;
    if (!v || !v.active || v.wrecked || v.flooded || !p.alive) {
      const wasExit = tr.kind === 'exit';
      this.cancelTransition();
      if (wasExit && p.inVehicle) this.exit();
      return;
    }
    if (tr.kind === 'enter' && (g.input.isActionDown('forward') || g.input.isActionDown('back')
      || g.input.isActionDown('left') || g.input.isActionDown('right'))) {
      this.cancelTransition();
      return;
    }
    tr.t += dt;
    const f = clamp(tr.t / tr.dur, 0, 1);
    if (tr.kind === 'enter') {
      if (f < 0.42) {
        const s = f / 0.42;
        p.teleport(tr.startX + (tr.doorX - tr.startX) * s, tr.startZ + (tr.doorZ - tr.startZ) * s, v.yaw + tr.side * -Math.PI * 0.5);
        p.enterT = 0.25;
        if (f > 0.14) v.setDoorTarget?.(tr.doorKey, tr.maxAngle);
      } else if (f < 0.85) {
        const s = (f - 0.42) / 0.43;
        p.teleport(tr.doorX + (v.x - tr.doorX) * s * 0.6, tr.doorZ + (v.z - tr.doorZ) * s * 0.6, v.yaw);
        p.enterT = 0.25;
      } else {
        v.setDoorTarget?.(tr.doorKey, 0);
      }
      if (f >= 1) {
        v.setDoorTarget?.(tr.doorKey, 0);
        this.transition = null;
        this.enter(v);
      }
    } else if (tr.kind === 'exit') {
      if (f >= 0.72) {
        v.setDoorTarget?.(tr.doorKey, 0);
        this.transition = null;
        this.exit();
      }
    }
  }

  enter(v) {
    const g = this.game;
    const p = g.player;
    if (!v || v.role === 'ems' || p.inVehicle || !p.alive) return false;
    this.transition = null;
    if (v.driver === 'npc' || v.driver === 'cop') {
      const wasCop = v.driver === 'cop';
      g.peds.ejectDriver(v, wasCop);
      g.police.reportCrime(wasCop ? 'carjack_cop' : 'carjack', v.x, v.z);
    }
    v.driver = 'player';
    v.hazards = false;
    if (v.kinematic) v.setKinematic(false);
    v.body.wakeUp();
    v.controls.throttle = v.controls.brake = v.controls.steer = 0;
    v.controls.handbrake = false;
    if (v.role === 'traffic' || v.pooled) v.stolen = true;
    v.aiData = null;
    this.steerIn = 0;
    p.enterVehicle(v);
    if (v.turret) {
      g.hud.updateWeapon();
      g.hud.hint(`Look to aim · ${g.input.touch ? 'Tap FIRE' : bindingLabel('attack')} for cannon`, 3500);
    } else if (v.type.sirenMount) {
      g.hud.hint(`${g.input.touch ? 'HORN' : bindingLabel('horn')} toggles the siren`, 2500);
    }
    g.cam.snap = true;
    g.audio.doorClose();
    g.audio.startEngine(v.typeId, v.type.engine);
    this.cockpit.attach(v);
    g.events.emit('enterVehicle', v);
    g.mission?.onEnterVehicle?.(v);
    return true;
  }

  _exitSpot(v) {
    const g = this.game;
    const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    const hw = v.type.size[0] / 2 + 0.9, hl = v.type.size[1] / 2 + 0.9;
    const cands = [[cy * hw, -sy * hw], [-cy * hw, sy * hw], [-sy * hl, -cy * hl], [sy * hl, cy * hl]];
    for (const [ox, oz] of cands) {
      const x = v.x + ox, z = v.z + oz;
      if (g.layout.insideBuilding(x, z, 0.5)) continue;
      if (!inBounds(x, z, 4)) continue;
      if (!g.physics.lineOfSight(v.x, 1.0, v.z, x, 1.0, z)) continue;
      return { x, z };
    }
    return { x: v.x, z: v.z };
  }

  exit() {
    const g = this.game;
    const p = g.player;
    const v = p.inVehicle;
    if (!v) return false;
    const spd = Math.abs(v.speed);
    const spot = this._exitSpot(v);
    v.driver = null;
    v.setDoorTarget?.('fl', 0);
    v.setDoorTarget?.('fr', 0);
    this.cockpit.detach();
    if (g.cam?.mode === 'cockpit') g.cam.setMode('third');
    v.controls.throttle = v.controls.brake = v.controls.steer = 0;
    v.controls.handbrake = spd > 3;
    p.exitVehicle(spot.x, spot.z, v.yaw);
    g.audio.stopEngine();
    g.audio.doorClose();
    if (spd > 14) p.takeDamage((spd - 14) * 1.5, 'jump');
    g.cam.snap = true;
    g.events.emit('exitVehicle', v);
    g.mission?.onExitVehicle?.(v);
    return true;
  }

  ejectPlayer(v, hard) {
    const g = this.game;
    const p = g.player;
    if (!p.inVehicle) return;
    const spot = this._exitSpot(v);
    this.cancelTransition();
    this.cockpit.detach();
    if (g.cam?.mode === 'cockpit') g.cam.setMode('third');
    v.driver = null;
    p.exitVehicle(spot.x, spot.z, v.yaw);
    g.audio.stopEngine();
    if (hard) p.takeDamage(25 + Math.abs(v.speed) * 0.5, 'explosion');
    g.events.emit('exitVehicle', v);
  }

  // ---- per-step hooks ---------------------------------------------------------------------
  applyQuality() {
    for (const v of this.list) v.applyQuality();
    this.game.opening?.car.applyQuality();
    const enabled = settings.get('quality') !== 'low';
    for (const light of this.headSpots) {
      light.visible = enabled;
      if (!enabled) light.intensity = 0;
    }
    this.sirenLight.visible = enabled;
    if (!enabled) this.sirenLight.intensity = 0;
  }

  fixedPre(dt) {
    for (const v of this.list) v.prePhysics(dt);
  }
  fixedPost(dt) {
    for (const v of this.list) v.postPhysics(dt);
  }

  // ---- frame update -----------------------------------------------------------------------
  sampleControls(dt) {
    const g = this.game;
    const p = g.player;
    const inp = g.input;
    const pv = p.inVehicle;

    if (pv && g.canControl) {
      const c = pv.controls;
      if (g.mission?.active?.countdown>0) {
        c.throttle=c.brake=c.steer=this.steerIn=0;
        c.handbrake=true;
        return;
      }
      const W = inp.isActionDown('forward'), S = inp.isActionDown('back');
      const A = inp.isActionDown('left'), D = inp.isActionDown('right');
      c.throttle = W ? 1 : 0;
      c.brake = S ? 1 : 0;
      c.handbrake = inp.isActionDown('jump');
      const target = (D ? 1 : 0) - (A ? 1 : 0);
      const sp = Math.abs(pv.speed);
      const lim = 1 - clamp(sp / pv.type.maxSpeed, 0, 1) * 0.55;
      const rate = target === 0 ? 7 : 5.5;
      this.steerIn = damp(this.steerIn, target * lim, rate, dt);
      c.steer = this.steerIn;
      // Emergency vehicles toggle the lightbar and siren with the horn button.
      if (pv.type.sirenMount && inp.wasActionPressed('horn')) pv.siren = !pv.siren;
      if (!pv.type.sirenMount && inp.isActionDown('horn')) {
        if (!this.hornOn) { this.hornOn = true; g.audio.hornStart(pv.typeId === 'motorcycle' ? 1.6 : 1); }
        g.police.onPlayerHonk?.(pv);
      } else if (this.hornOn) {
        this.hornOn = false;
        g.audio.hornStop();
      }
      const surf = g.layout.surfaceAt(pv.x, pv.z);
      const localWet = g.env.localWetnessAt ? g.env.localWetnessAt(pv.x, pv.z) : g.env.wetF;
      const inCockpit = g.cam?.mode === 'cockpit';
      const enclosed = pv.typeId !== 'motorcycle' && pv.typeId !== 'spider';
      g.audio.updateEngine(
        clamp(sp / pv.type.maxSpeed, 0, 1.1),
        c.throttle,
        c.handbrake,
        pv.gear,
        clamp(Math.abs(pv.latSpeed) / 6.5, 0, 1),
        surf,
        {
          rpmNorm: pv.rpmNorm,
          load: pv.engineLoad,
          shifting: pv.shifting,
          shiftCount: pv.shiftCount,
          shiftDir: pv.drivetrain.lastShiftDir,
          wetness: localWet,
          rain: enclosed ? g.env.rainF : 0,
          cockpit: inCockpit,
          outOfFuel: pv.outOfFuel,
          sheltered: g.env.isShelteredAt ? g.env.isShelteredAt(pv.x, pv.z) : false,
        },
      );
    } else if (pv) {
      pv.controls.throttle = 0; pv.controls.brake = 0;
      pv.controls.handbrake = true; pv.controls.steer = this.steerIn = 0;
    }
    if ((!pv || !g.canControl) && this.hornOn) { this.hornOn = false; g.audio.hornStop(); }
  }

  update(dt) {
    const g = this.game, p = g.player, pv = p.inVehicle;
    this._updateTransition(dt);
    this.cockpit.update(dt);

    const cam = g.camera.position;
    let nearestSiren = null, sirenD2 = 75 * 75;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const v = this.list[i];
      v.update(dt, cam);
      if (v.active && v.siren && !v.wrecked) {
        const d2 = (v.x - cam.x) ** 2 + (v.z - cam.z) ** 2;
        if (d2 < sirenD2) { sirenD2 = d2; nearestSiren = v; }
      }
      if (v.wrecked && v.wreckTimer <= 0 && v.driver === null) this.retire(v, cam);
    }

    // Update real spotlight & siren light pool (Medium / High only)
    const allowReal = this.sirenLight.visible;
    if (allowReal && pv && pv.lightsOn && !pv.wrecked) {
      const sy = Math.sin(pv.yaw), cy = Math.cos(pv.yaw);
      const halfL = pv.type.size[1] * 0.48;
      const offX = pv.typeId === 'motorcycle' ? 0 : pv.type.size[0] * 0.34;
      const gy = g.layout.groundY(pv.x, pv.z) + (pv.type.headlightHeight ?? 0.72);
      for (let i = 0; i < 2; i++) {
        const sp = this.headSpots[i];
        if (pv.typeId === 'motorcycle' && i === 1) { sp.intensity = 0; continue; }
        const side = i === 0 ? -offX : offX;
        const ox = pv.x + sy * halfL + cy * side;
        const oz = pv.z + cy * halfL - sy * side;
        sp.position.set(ox, gy, oz);
        sp.target.position.set(ox + sy * 20, gy - 1.3, oz + cy * 20);
        sp.target.updateMatrixWorld();
        sp.intensity = 28 * g.env.lampF;
      }
    } else {
      for (const sp of this.headSpots) sp.intensity = 0;
    }
    if (allowReal && nearestSiren) {
      const ph = Math.floor(g.time * 7.5) % 2;
      this.sirenLight.color.setHex(ph === 0 ? 0xff2424 : 0x2468ff);
      const [height, offset] = nearestSiren.type.sirenMount;
      this.sirenLight.position.set(nearestSiren.x + Math.sin(nearestSiren.yaw) * offset,
        nearestSiren.group.position.y + height + 0.79, nearestSiren.z + Math.cos(nearestSiren.yaw) * offset);
      this.sirenLight.intensity = 9;
    } else {
      this.sirenLight.intensity = 0;
    }
    // keep owned vehicle health in sync
    if (pv && pv.owned) pv.owned.health = pv.health;

    // run-over of the on-foot player
    if (!pv && p.alive && g.state === 'playing') {
      for (const v of this.list) {
        if (!v.active || v.wrecked || v.driver === null || v.driver === 'player') continue;
        if (Math.abs(v.speed) < 3.5) continue;
        if (v.distTo(p.x, p.z) < 0.55) {
          p.takeDamage(Math.min(45, Math.abs(v.speed) * 2.4), 'vehicle', v.x, v.z);
          const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
          p.vx = sy * Math.abs(v.speed) * 0.6; p.vz = cy * Math.abs(v.speed) * 0.6;
          g.audio.thud();
          g.cam.addShake(0.5);
        }
      }
    }
  }

  retire(v, camPos) {
    const dx = v.x - camPos.x, dz = v.z - camPos.z;
    if (dx * dx + dz * dz < 40 * 40 && v.wreckTimer > -20) return; // wait until out of sight
    if (v.pooled) {
      v.setActive(false);
      v.stolen = false;
      v.wrecked = false;
      v.resetState();
      v.body.setLinearDamping(0.2);
    } else if (v.owned) {
      v.setActive(false);
      this.remove(v);
    } else {
      this.remove(v);
    }
  }

  vehiclesNear(x, z, r) {
    const out = [];
    const r2 = r * r;
    for (const v of this.list) {
      if (!v.active) continue;
      const dx = v.x - x, dz = v.z - z;
      if (dx * dx + dz * dz < r2) out.push(v);
    }
    return out;
  }

  nearestVehicle(x, z, maxD = 30, filter = null) {
    let best = null, bd = maxD * maxD;
    for (const v of this.list) {
      if (!v.active || (filter && !filter(v))) continue;
      const dx = v.x - x, dz = v.z - z;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }
}
