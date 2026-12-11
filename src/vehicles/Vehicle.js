import * as THREE from 'three';
import { VEHICLE_TYPES, acquireModel, releaseModel, wheelGeometry, sirenGeometry } from './VehicleTypes.js';
import { clamp, lerp, damp } from '../utils/math.js';
import { RAPIER } from '../physics/PhysicsWorld.js';
import { disposeObject } from '../utils/dispose.js';
import { settings } from '../core/Settings.js';

let _id = 0;
let sharedMats = null;
let sirenGeo = null;

function getShared(assets) {
  if (!sharedMats) {
    sharedMats = {
      lightsOn: new THREE.MeshBasicMaterial({ vertexColors: true }),
      lightsOff: new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x5c5c5c }),
      red: new THREE.MeshBasicMaterial({ color: 0xff2020 }),
      blue: new THREE.MeshBasicMaterial({ color: 0x2a5cff }),
    };
    sirenGeo = sirenGeometry();
  }
  return sharedMats;
}

/**
 * A vehicle: Rapier body (dynamic, or kinematic while traffic AI drives it),
 * a low-poly mesh and an arcade driving model.
 */
export class Vehicle {
  constructor(game, typeId, color, role = 'parked') {
    this.game = game;
    this.id = ++_id;
    this.typeId = typeId;
    this.type = VEHICLE_TYPES[typeId];
    this.color = color ?? this.type.colors[0];
    this.role = role;
    this.isVehicle = true;
    const T = this.type;
    this.maxHealth = T.hp;
    this.health = T.hp;
    this.wrecked = false;
    this.wreckTimer = 0;
    this.driver = null; // 'player' | 'npc' | 'cop' | null
    this.stolen = false;
    this.owned = null; // owned-vehicle record
    this.pooled = false;
    this.mission = false;
    this.controls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.x = 0; this.z = 0; this.yaw = 0; this.vx = 0; this.vz = 0;
    this.speed = 0; // signed forward speed
    this.yawRate = 0;
    this.steerVis = 0;
    this.kinematic = false;
    this.active = true;
    this.impactCd = 0;
    this.lastVx = 0; this.lastVz = 0;
    this.lightsOn = false;
    this.siren = false;
    this.wheelSpin = 0;
    this.smokeT = 0;
    this.lean = 0;
    this.pitchVis = 0;
    this.prevSpeed = 0;
    this.hornT = 0;
    this.burnT = 0;
    this.aiData = null;

    const M = game.assets.mat;
    const sh = getShared(game.assets);
    this.model = acquireModel(typeId, this.color);
    this.group = new THREE.Group();
    this.tilt = new THREE.Group();
    this.group.add(this.tilt);
    this.bodyMat = game.assets.makeBodyMaterial(settings.get('quality') === 'high');
    game.shadowRig?.registerMaterial(this.bodyMat);
    this.bodyMesh = new THREE.Mesh(this.model.body, this.bodyMat);
    this.bodyMesh.castShadow = true;
    this.lightsMesh = new THREE.Mesh(this.model.lights, sh.lightsOff);
    this.tilt.add(this.bodyMesh, this.lightsMesh);
    // wheels
    this.wheels = [];
    const w = T.wheel;
    const wg = wheelGeometry(typeId);
    const wpos = w.single ? [[0, w.zf, true], [0, w.zr, false]] : [[w.x, w.zf, true], [-w.x, w.zf, true], [w.x, w.zr, false], [-w.x, w.zr, false]];
    for (const [px, pz, front] of wpos) {
      const pivot = new THREE.Group();
      pivot.position.set(px, w.r, pz);
      const m = new THREE.Mesh(wg, M.vertex);
      pivot.add(m);
      this.tilt.add(pivot);
      this.wheels.push({ pivot, mesh: m, front });
    }
    if (typeId === 'police') {
      this.sirenR = new THREE.Mesh(sirenGeo, sh.red);
      this.sirenB = new THREE.Mesh(sirenGeo, sh.blue);
      this.sirenR.position.set(0.27, 1.64, -0.15);
      this.sirenB.position.set(-0.27, 1.64, -0.15);
      this.sirenR.scale.set(1, 1, 1);
      this.tilt.add(this.sirenR, this.sirenB);
      this.sirenR.visible = this.sirenB.visible = false;
    }
    // headlight beam on the ground
    this.beam = new THREE.Mesh(game.assets.geo.plane, M.beam);
    this.beam.scale.set(10, 1, 5.5);
    this.beam.position.set(0, 0.13, T.size[1] / 2 + 5);
    this.beam.rotation.y = -Math.PI / 2;
    this.beam.visible = false;
    this.beam.renderOrder = 2;
    this.group.add(this.beam);
    game.scene.add(this.group);

    // physics
    const { body, collider } = game.physics.createVehicleBody(0, 0, 0, T.half, T.mass, false);
    this.body = body;
    this.collider = collider;
    game.physics.owners.set(collider.handle, this);
    this.applyDamageTint();
  }

  // ---- state helpers ----------------------------------------------------
  get half() {
    return this.type.half;
  }
  get speedKmh() {
    return Math.abs(this.speed) * 3.6;
  }
  get healthPct() {
    return clamp(this.health / this.maxHealth, 0, 1);
  }
  get isDrivable() {
    return !this.wrecked && this.active;
  }

  place(x, z, yaw) {
    this.x = x; this.z = z; this.yaw = yaw;
    this.body.setTranslation({ x, y: 0, z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.vx = this.vz = this.speed = this.lastVx = this.lastVz = 0;
    this.group.position.set(x, 0, z);
    this.group.rotation.y = yaw;
  }

  setKinematic(flag) {
    if (this.kinematic === flag) return;
    this.kinematic = flag;
    this.body.setBodyType(flag ? RAPIER.RigidBodyType.KinematicPositionBased : RAPIER.RigidBodyType.Dynamic, true);
    if (!flag) {
      this.body.setLinvel({ x: this.vx, y: 0, z: this.vz }, true);
      this.lastVx = this.vx; this.lastVz = this.vz;
    }
  }

  setActive(flag) {
    this.active = flag;
    this.group.visible = flag;
    this.body.setEnabled(flag);
    if (!flag) {
      this.driver = null;
      this.siren = false;
    }
  }

  /** Reset to a fresh undamaged state (used when recycling pooled vehicles). */
  resetState() {
    this.health = this.maxHealth;
    this.wrecked = false;
    this.wreckTimer = 0;
    this.burnT = 0;
    this.stolen = false;
    this.controls.throttle = this.controls.brake = this.controls.steer = 0;
    this.controls.handbrake = false;
    this.applyDamageTint();
  }

  repair(amount = null) {
    if (this.wrecked) return;
    this.health = amount == null ? this.maxHealth : Math.min(this.maxHealth, this.health + amount);
    this.applyDamageTint();
  }

  applyDamageTint() {
    if (this.wrecked) this.bodyMat.color.setRGB(0.12, 0.11, 0.1);
    else {
      const k = 0.45 + 0.55 * this.healthPct;
      this.bodyMat.color.setRGB(k, k * 0.98, k * 0.96);
    }
  }

  /** Distance from a world point to the vehicle footprint (0 when inside). */
  distTo(px, pz) {
    const dx = px - this.x, dz = pz - this.z;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const f = dx * sy + dz * cy, r = -dx * cy + dz * sy;
    const hl = this.type.size[1] / 2, hw = this.type.size[0] / 2;
    const ex = Math.max(Math.abs(f) - hl, 0), ey = Math.max(Math.abs(r) - hw, 0);
    return Math.hypot(ex, ey);
  }

  // ---- damage ---------------------------------------------------------------
  damage(amount, source = null) {
    if (this.wrecked || amount <= 0) return;
    this.health -= amount;
    if (this.owned) this.owned.health = Math.max(0, this.health);
    this.applyDamageTint();
    if (this.health <= 0) this.explode(source);
  }

  explode(source = null) {
    if (this.wrecked) return;
    this.wrecked = true;
    this.health = 0;
    this.wreckTimer = 50;
    const g = this.game;
    const y = 0.8;
    g.fx.explosion(this.x, y, this.z);
    g.audio.explosion(g.camera.position.distanceTo(this.group.position));
    g.cam.addShake(clamp(1.2 - g.camera.position.distanceTo(this.group.position) / 60, 0, 1));
    if (this.owned) { this.owned.health = 0; this.owned.destroyed = true; }
    this.applyDamageTint();
    this.siren = false;
    this.lightsOn = false;
    // area damage
    g.onExplosion(this.x, this.z, 7, 70, this, source);
    if (this.driver === 'player') {
      g.vehicles.ejectPlayer(this, true);
    } else if (this.driver === 'npc' || this.driver === 'cop') {
      this.driver = null;
    }
    this.controls.throttle = this.controls.brake = this.controls.steer = 0;
    this.body.setLinvel({ x: this.vx * 0.5, y: 0, z: this.vz * 0.5 }, true);
    this.body.setLinearDamping(1.5);
    g.events.emit('vehicleWrecked', this, source);
  }

  onImpact(dv) {
    const g = this.game;
    if (dv > 12 && this.driver === 'player') {
      g.player.takeDamage((dv - 12) * 1.6, 'crash');
    }
    const dmg = Math.pow(dv - 5, 1.15) * 2.2 * (this.type.hp >= 140 ? 0.8 : 1);
    this.damage(dmg, g.vehicles.lastImpactSource);
    g.fx.sparks(this.x, 0.7, this.z, Math.min(10, Math.floor(dv)), 0xffd070);
    const camD = g.camera.position.distanceTo(this.group.position);
    g.audio.crash(Math.min(1, dv / 18), camD);
    if (this.driver === 'player') g.cam.addShake(Math.min(1, dv / 15));
    g.events.emit('vehicleImpact', this, dv);
  }

  // ---- physics ------------------------------------------------------------------
  prePhysics(dt) {
    if (!this.active || this.kinematic) return;
    const b = this.body;
    const v = b.linvel();
    if (this.impactCd > 0) this.impactCd -= dt;
    const dvx = v.x - this.lastVx, dvz = v.z - this.lastVz;
    const dv = Math.hypot(dvx, dvz);
    if (dv > 5 && this.impactCd <= 0 && !this.wrecked) {
      this.impactCd = 0.2;
      this.onImpact(dv);
    }
    const q = b.rotation();
    this.yaw = 2 * Math.atan2(q.y, q.w);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const c = this.controls;
    const driven = this.driver !== null && !this.wrecked;
    let nvx = v.x, nvz = v.z;
    if (driven) {
      const T = this.type;
      const rain = this.game.env ? this.game.env.rainF : 0;
      let vf = v.x * sy + v.z * cy;
      let vr = -v.x * cy + v.z * sy;
      const maxS = T.maxSpeed * (this.healthPct < 0.3 ? 0.8 : 1);
      if (c.throttle > 0) {
        if (vf < -0.5) vf += T.brake * dt;
        else if (vf < maxS) vf += T.accel * c.throttle * (1 - clamp(vf / maxS, 0, 1) * 0.92) * dt;
      }
      if (c.brake > 0) {
        if (vf > 0.5) vf -= T.brake * c.brake * dt;
        else vf -= T.accel * 0.62 * c.brake * dt * (1 - clamp(-vf / T.reverse, 0, 1));
      }
      if (c.throttle <= 0 && c.brake <= 0) {
        const s = Math.sign(vf);
        vf -= s * Math.min(Math.abs(vf), (1.5 + Math.abs(vf) * 0.06) * dt);
      }
      if (vf > maxS) vf -= (vf - maxS) * 1.2 * dt;
      if (c.handbrake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 13 * dt);
      const grip = c.handbrake ? 1.3 : T.grip * (1 - 0.3 * rain);
      vr *= Math.exp(-grip * dt);
      nvx = sy * vf - cy * vr;
      nvz = cy * vf + sy * vr;
      const sp = Math.abs(vf);
      const f1 = clamp(sp / 4, 0, 1) * (1 - 0.6 * clamp(sp / T.maxSpeed, 0, 1));
      const dir = vf >= -0.3 ? 1 : -1;
      const target = -c.steer * T.turn * f1 * dir * (c.handbrake ? 1.45 : 1);
      const av = b.angvel();
      b.setAngvel({ x: 0, y: lerp(av.y, target, 1 - Math.exp(-11 * dt)), z: 0 }, true);
      b.setLinearDamping(0.05);
      if (this.game.layout.inWater(this.x, this.z)) {
        nvx *= Math.exp(-1.2 * dt); nvz *= Math.exp(-1.2 * dt);
        this.damage(5 * dt);
      }
      b.setLinvel({ x: nvx, y: 0, z: nvz }, true);
    } else if (!this.wrecked) {
      b.setLinearDamping(1.6);
      b.setAngularDamping(2.5);
    }
    this.lastVx = nvx;
    this.lastVz = nvz;
  }

  postPhysics() {
    if (!this.active || this.kinematic) return;
    const t = this.body.translation();
    const v = this.body.linvel();
    this.x = t.x; this.z = t.z;
    this.vx = v.x; this.vz = v.z;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    this.speed = v.x * sy + v.z * cy;
    this.yawRate = this.body.angvel().y;
  }

  /** Called by traffic AI inside the fixed step: advance along heading. */
  kinematicStep(dt) {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    this.vx = sy * this.speed;
    this.vz = cy * this.speed;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.body.setNextKinematicTranslation({ x: this.x, y: 0, z: this.z });
    this.body.setNextKinematicRotation({ x: 0, y: Math.sin(this.yaw / 2), z: 0, w: Math.cos(this.yaw / 2) });
  }

  // ---- visuals ---------------------------------------------------------------------
  update(dt, camPos) {
    if (!this.active) return;
    const g = this.game;
    const dx = this.x - camPos.x, dz = this.z - camPos.z;
    const d2 = dx * dx + dz * dz;
    const dd = g.drawDistanceSq;
    const vis = d2 < dd || this.driver === 'player';
    this.group.visible = vis;
    if (this.wrecked) {
      this.wreckTimer -= dt;
      this.burnT += dt;
    }
    if (!vis && !this.wrecked) {
      this.group.position.set(this.x, 0, this.z);
      this.group.rotation.y = this.yaw;
      return;
    }
    this.group.position.set(this.x, 0, this.z);
    this.group.rotation.y = this.yaw;
    const T = this.type;
    // wheels
    const steerTarget = this.controls.steer * 0.5;
    this.steerVis = damp(this.steerVis, steerTarget, 12, dt);
    this.wheelSpin += (this.speed / T.wheel.r) * dt;
    for (const w of this.wheels) {
      w.pivot.rotation.y = w.front ? this.steerVis : 0;
      w.mesh.rotation.x = this.wheelSpin;
    }
    // body roll / pitch
    const acc = (this.speed - this.prevSpeed) / Math.max(dt, 0.001);
    this.prevSpeed = this.speed;
    const tiltTarget = clamp(this.yawRate * this.speed * -0.012, -0.12, 0.12);
    this.lean = damp(this.lean, this.typeId === 'motorcycle' ? clamp(this.yawRate * this.speed * -0.03, -0.55, 0.55) : tiltTarget, 6, dt);
    this.pitchVis = damp(this.pitchVis, clamp(-acc * 0.004, -0.05, 0.05), 6, dt);
    this.tilt.rotation.z = this.lean;
    this.tilt.rotation.x = this.pitchVis;
    // lights
    const lampOn = g.env.lampF > 0.25;
    const lit = (this.driver !== null && !this.wrecked && lampOn);
    if (lit !== this.lightsOn) {
      this.lightsOn = lit;
      this.lightsMesh.material = lit ? sharedMats.lightsOn : sharedMats.lightsOff;
    }
    this.beam.visible = lit && d2 < 90 * 90;
    if (this.siren && !this.wrecked) {
      const ph = Math.floor(g.time * 7) % 2;
      this.sirenR.visible = ph === 0;
      this.sirenB.visible = ph === 1;
    } else if (this.sirenR) {
      this.sirenR.visible = this.sirenB.visible = false;
    }
    // damage smoke / fire
    if (d2 < 120 * 120 && (this.healthPct < 0.35 || this.wrecked)) {
      this.smokeT -= dt;
      if (this.smokeT <= 0) {
        this.smokeT = this.wrecked ? 0.07 : this.healthPct < 0.18 ? 0.1 : 0.2;
        const fx = this.x + Math.sin(this.yaw) * T.size[1] * 0.3;
        const fz = this.z + Math.cos(this.yaw) * T.size[1] * 0.3;
        g.fx.smoke(fx, 1.0, fz, this.wrecked ? 0.12 : 0.5);
        if (this.wrecked || this.healthPct < 0.15) g.fx.fire(fx, 0.9, fz);
      }
    }
  }

  dispose() {
    const g = this.game;
    g.physics.owners.delete(this.collider.handle);
    g.physics.remove(this.body);
    this.group.removeFromParent();
    g.shadowRig?.unregisterMaterial(this.bodyMat);
    this.bodyMat.dispose();
    releaseModel(this.model);
    this.beam.removeFromParent();
    void disposeObject;
  }
}
