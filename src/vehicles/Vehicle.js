import { paintScars } from './Condition.js';
import { GeoBuilder } from '../utils/GeoBuilder.js';
import * as THREE from 'three';
import { VEHICLE_TYPES, acquireModel, releaseModel, wheelGeometry, sirenGeometry } from './VehicleTypes.js';
import { RIM_COLORS, applyPerformanceSpec, normalizeUpgrades, spoilerGeometry } from './Customization.js';
import { integrateDrive } from './RoadDynamics.js';
import { createDrivetrainState, resetDrivetrainState } from './Drivetrain.js';
import { createSuspensionState, stepSuspension } from './Suspension.js';
import { loadSedanTemplate, createSedanInstance, isSedanTemplateReady } from './SedanModel.js';
import { SWIM_DEPTH } from '../world/Waterways.js';
import { clamp, damp } from '../utils/math.js';
import { G_PROP, G_VEHICLE, RAPIER } from '../physics/PhysicsWorld.js';
import { settings } from '../core/Settings.js';

const scarGeo = new THREE.BoxGeometry();
const scarMat = new THREE.MeshStandardMaterial({color:0x77797a,roughness:.87});
let _id = 0;
let sharedMats = null;
let sirenGeo = null;
const impactPosition = new THREE.Vector3();

function getShared() {
  if (!sharedMats) {
    sharedMats = {
      headOn: new THREE.MeshBasicMaterial({ color: 0xfff8dc }),
      headOff: new THREE.MeshBasicMaterial({ color: 0xd4e8f7 }),
      tailDim: new THREE.MeshBasicMaterial({ color: 0x991616 }),
      tailBrake: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2424).multiplyScalar(2.5) }),
      tailOff: new THREE.MeshBasicMaterial({ color: 0xad1729 }),
      revOn: new THREE.MeshBasicMaterial({ color: 0xf4f8ff }),
      indOn: new THREE.MeshBasicMaterial({ color: 0xffa818 }),
      red: new THREE.MeshBasicMaterial({ color: 0xff2222 }),
      blue: new THREE.MeshBasicMaterial({ color: 0x2664ff }),
    };
    sirenGeo = sirenGeometry();
  }
  return sharedMats;
}

/**
 * A vehicle: Rapier body (dynamic, or kinematic while traffic AI drives it),
 * sculpted multi-part low-poly mesh, 4-channel lighting, vertex-dent damage,
 * suspension/weight-transfer feel, drift slip, and pooled tire/exhaust FX.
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
    this.driver = null; // 'player' | 'npc' | 'cop' | 'medic' | null
    this.stolen = false;
    this.flat = 0; // shredded tires, 0-4
    this.pullSide = Math.random() < 0.5 ? -1 : 1;
    this.puncturedAt = -99;
    this.upgrades = normalizeUpgrades(null);
    this.tunedSpec = {};
    this.spoilerMesh = null;
    this.rimCaps = [];
    this.rimMat = null;
    this.rimGeo = null;
    this.owned = null;
    this.pooled = false;
    this.mission = false;
    this.controls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.x = 0; this.z = 0; this.yaw = 0; this.vx = 0; this.vz = 0;
    this.speed = 0;
    this.latSpeed = 0;
    this.yawRate = 0;
    this.steerVis = 0;
    this.driveStep = {};
    this.drivetrain = createDrivetrainState(T);
    this.suspension = createSuspensionState(T);
    this._driveOpts = { grade: 0, wheelGrip: 1, handlingMode: 'realistic', infiniteFuel: false };
    this._fixedPrevFwd = 0;
    this._fixedPrevLat = 0;
    this.gear = 1;
    this.kinematic = false;
    this.active = true;
    this.impactCd = 0;
    this.scrapeCd = 0;
    this.lastVx = 0; this.lastVz = 0;
    this.lightsOn = false;
    this.braking = false;
    this.siren = false;
    this.wheelSpin = 0;
    this.smokeT = 0;
    this.fxT = 0;
    this.exhaustT = 0;
    this.lean = 0;
    this.pitchVis = 0;
    this.suspY = 0;
    this.suspVel = 0;
    this.lastGroundY = 0.04;
    this.prevSpeed = 0;
    this.hornT = 0;
    this.extinguished = false;
    this.burnT = 0;
    this.aiData = null;
    this._dentGeo = null;
    this._cracked = false;
    this.glbRig = null;
    this.doorAngles = { fl: 0, fr: 0, rl: 0, rr: 0 };
    this.doorTargets = { fl: 0, fr: 0, rl: 0, rr: 0 };
    this.hoodAngle = 0;
    this.trunkAngle = 0;
    this.wiperAngle = 0;
    this._wiperPhase = 0;
    this.damageZones = { front: 0, rear: 0, left: 0, right: 0, headL: false, headR: false, tailL: false, tailR: false };

    const M = game.assets.mat;
    const sh = getShared();
    this.model = acquireModel(typeId, this.color);
    this.group = new THREE.Group();
    this.tilt = new THREE.Group();
    this.group.add(this.tilt);
    this.scars = Array.from({length:4},()=>{
      const scar=new THREE.Mesh(scarGeo,scarMat);
      scar.visible=false;
      this.tilt.add(scar);
      return scar;
    });

    // Body paint
    this.bodyMat = game.assets.makeBodyMaterial(settings.get('quality') === 'high');
    game.shadowRig?.registerMaterial(this.bodyMat);
    this.bodyMesh = new THREE.Mesh(this.model.body, this.bodyMat);
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.tilt.add(this.bodyMesh);
    if (this.model.turret) {
      this.turret = new THREE.Mesh(this.model.turret, this.bodyMat);
      this.turret.castShadow = this.turret.receiveShadow = true;
      this.tilt.add(this.turret);
    }
    if (this.model.tracks) {
      // The belts stay on the road as the hull rocks above them.
      const tracks = new THREE.Mesh(this.model.tracks, M.vertex);
      tracks.castShadow = tracks.receiveShadow = true;
      this.group.add(tracks);
    }

    // Separate reflective cabin glass (swaps to cracked texture on damage)
    if (this.model.glass) {
      this.glassMesh = new THREE.Mesh(this.model.glass, M.carGlass);
      this.tilt.add(this.glassMesh);
    }
    // License plates
    if (this.model.plates) {
      this.plateMesh = new THREE.Mesh(this.model.plates, M.plate);
      this.tilt.add(this.plateMesh);
    }

    // 4-channel vehicle lights (headlights, taillights/brake, reverse, indicators)
    if (this.model.head) {
      this.headMesh = new THREE.Mesh(this.model.head, sh.headOff);
      this.tilt.add(this.headMesh);
    }
    if (this.model.tail) {
      this.tailMesh = new THREE.Mesh(this.model.tail, sh.tailOff);
      this.tilt.add(this.tailMesh);
    }
    if (this.model.rev) {
      this.revMesh = new THREE.Mesh(this.model.rev, sh.revOn);
      this.revMesh.visible = false;
      this.tilt.add(this.revMesh);
    }
    if (this.model.indL) {
      this.indLMesh = new THREE.Mesh(this.model.indL, sh.indOn);
      this.indLMesh.visible = false;
      this.tilt.add(this.indLMesh);
    }
    if (this.model.indR) {
      this.indRMesh = new THREE.Mesh(this.model.indR, sh.indOn);
      this.indRMesh.visible = false;
      this.tilt.add(this.indRMesh);
    }

    // Separate wheels that spin and steer (mounted on group, slightly coupled to ground)
    this.wheels = [];
    const w = T.wheel;
    const wg = wheelGeometry(typeId);
    const axles = w.axles ?? 2;
    for (let i = 0; i < axles; i++) {
      const pz = w.zf + (w.zr - w.zf) * i / (axles - 1);
      for (const px of w.single ? [0] : [w.x, -w.x]) {
        const pivot = new THREE.Group();
        pivot.position.set(px, w.r + (w.lift ?? 0), pz);
        const m = new THREE.Mesh(wg, M.vertex);
        m.castShadow = true;
        pivot.add(m);
        (typeId === 'motorcycle' ? this.tilt : this.group).add(pivot);
        this.wheels.push({ pivot, mesh: m, front: i === 0, rear: i === axles - 1, px, pz });
      }
    }

    if (T.sirenMount) {
      const [height, z] = T.sirenMount;
      this.sirenR = new THREE.Mesh(this.model.sirenR ?? sirenGeo, sh.red);
      this.sirenB = new THREE.Mesh(this.model.sirenB ?? sirenGeo, sh.blue);
      // A full set of vehicle-specific strobes has its mounts baked into the mesh.
      if (!this.model.sirenR) {
        this.sirenR.position.set(0.32, height, z);
        this.sirenB.position.set(-0.32, height, z);
      }
      this.tilt.add(this.sirenR, this.sirenB);
      this.sirenR.visible = this.sirenB.visible = false;
    }

    // Lightweight ground headlight beam for NPC cars (player car uses real SpotLights on Medium/High)
    this.beam = new THREE.Mesh(game.assets.geo.plane, M.beam);
    this.beam.scale.set(10, 1, 5.2);
    this.beam.position.set(0, 0.13, T.size[1] / 2 + 5);
    this.beam.rotation.y = -Math.PI / 2;
    this.beam.visible = false;
    this.beam.renderOrder = 2;
    this.group.add(this.beam);

    // Shared radial falloff gives brake lights a small pool on the asphalt.
    this.brakePool = new THREE.Mesh(game.assets.geo.plane, M.brakePool);
    this.brakePool.position.set(0, 0.024, -T.size[1] / 2 - 0.34);
    this.brakePool.scale.set(T.size[0] * 1.7, 1, 2.7);
    this.brakePool.visible = false;
    this.brakePool.renderOrder = 2;
    this.group.add(this.brakePool);

    // Subtle volumetric forward headlight cones at night / rain / fog (Medium & High)
    const coneGeo = typeId === 'motorcycle' ? game.assets.geo.bikeCone : game.assets.geo.headCone;
    this.headCone = new THREE.Mesh(coneGeo, M.headCone);
    this.headCone.position.set(0, T.headlightHeight ?? (typeId === 'pickup' ? 0.82 : typeId === 'motorcycle' ? 0.80 : 0.62), T.size[1] * 0.51);
    this.headCone.visible = false;
    this.headCone.renderOrder = 3;
    this.tilt.add(this.headCone);
    game.scene.add(this.group);

    // Physics
    const { body, collider } = game.physics.createVehicleBody(0, 0, 0, T.half, T.mass, false);
    this.body = body;
    this.collider = collider;
    game.physics.owners.set(collider.handle, this);
    this.applyDamageTint();
    if (typeId === 'sedan') this._attachSedanGLB();
  }

  _attachSedanGLB() {
    const g = this.game;
    if (!g.renderer || this.glbRig || this._disposed) return;
    const mount = () => {
      if (this._disposed || this.glbRig || !isSedanTemplateReady()) return;
      const inst = createSedanInstance(this.color, g.assets, settings.get('quality') === 'high');
      if (!inst) return;
      this.glbRig = inst;
      g.shadowRig?.registerMaterial?.(inst.bodyMat);
      this.tilt.add(inst.root);
      this._syncGlbVisibility();
      this.applyDamageTint();
    };
    if (isSedanTemplateReady()) mount();
    else loadSedanTemplate().then(mount);
  }

  _syncGlbVisibility() {
    if (!this.glbRig) return;
    const useGlb = !!this.game.renderer && settings.get('quality') !== 'low' && !this.proxy?.visible;
    this.glbRig.root.visible = useGlb;
    this.bodyMesh.visible = !useGlb;
    if (this.glassMesh) this.glassMesh.visible = !useGlb;
    if (this.headMesh) this.headMesh.visible = !useGlb;
    if (this.tailMesh) this.tailMesh.visible = !useGlb;
    if (this.revMesh) this.revMesh.visible = !useGlb && this.revMesh.visible;
    if (this.indLMesh) this.indLMesh.visible = !useGlb && this.indLMesh.visible;
    if (this.indRMesh) this.indRMesh.visible = !useGlb && this.indRMesh.visible;
  }

  setDoorTarget(which, angle) {
    if (which in this.doorTargets) this.doorTargets[which] = clamp(angle, -1.2, 1.2);
  }

  // ---- state helpers ----------------------------------------------------
  get half() { return this.type.half; }
  get speedKmh() { return Math.abs(this.speed) * 3.6; }
  get healthPct() { return clamp(this.health / this.maxHealth, 0, 1); }
  get isDrivable() { return !this.wrecked && this.active; }
  get rpm() { return this.drivetrain.rpm; }
  get rpmNorm() { return this.drivetrain.rpmNorm; }
  get redlineRpm() { return this.drivetrain.redlineRpm; }
  get engineLoad() { return this.drivetrain.load; }
  get fuelPct() { return clamp(this.drivetrain.fuel / Math.max(1, this.drivetrain.fuelMax), 0, 1); }
  get engineTemp() { return this.drivetrain.engineTemp; }
  get overheating() { return this.drivetrain.overheating; }
  get outOfFuel() { return this.drivetrain.outOfFuel; }
  get shifting() { return this.drivetrain.shifting; }
  get shiftCount() { return this.drivetrain.shiftCount; }

  refuel(amount = null) {
    if (amount == null) this.drivetrain.fuel = this.drivetrain.fuelMax;
    else this.drivetrain.fuel = clamp(this.drivetrain.fuel + amount, 0, this.drivetrain.fuelMax);
    this.drivetrain.outOfFuel = this.drivetrain.fuel <= 0.001;
    if (this.owned) this.owned.fuel = this.fuelPct;
  }

  place(x, z, yaw) {
    this.x = x; this.z = z; this.yaw = yaw;
    this.body.setTranslation({ x, y: 0, z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.vx = this.vz = this.speed = this.latSpeed = this.lastVx = this.lastVz = 0;
    const gy = this.game.layout.groundY(x, z);
    this.lastGroundY = gy;
    this.suspY = 0; this.suspVel = 0;
    this.group.position.set(x, gy, z);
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

  _clearDents() {
    if (this._dentGeo) {
      this.bodyMesh.geometry = this.model.body;
      this._dentGeo.dispose();
      this._dentGeo = null;
    }
  }

  resetState() {
    this.health = this.maxHealth;
    this.wrecked = false;
    this.flooded = false;
    this.wreckTimer = 0;
    this.extinguished = false;
    this.burnT = 0;
    this.stolen = false;
    this.flat = 0;
    this.puncturedAt = -99;
    this.controls.throttle = this.controls.brake = this.controls.steer = 0;
    this.controls.handbrake = false;
    this.braking = false;
    this.hazards = false;
    if (this.spoilerMesh || this.rimCaps.length || this.upgrades.engine || this.upgrades.brakes || this.upgrades.tires) {
      this.upgrades = normalizeUpgrades(null);
      this._syncSpoiler();
      this._clearRimCaps();
    }
    this.yawRate = this.prevSpeed = this.steerVis = this.pitchVis = this.lean = 0;
    this._fixedPrevFwd = this._fixedPrevLat = 0;
    this.doorAngles.fl = this.doorAngles.fr = this.doorAngles.rl = this.doorAngles.rr = 0;
    this.doorTargets.fl = this.doorTargets.fr = this.doorTargets.rl = this.doorTargets.rr = 0;
    this.hoodAngle = this.trunkAngle = 0;
    this.damageZones = { front: 0, rear: 0, left: 0, right: 0, headL: false, headR: false, tailL: false, tailR: false };
    this.pullSide=0;
    paintScars(this);
    resetDrivetrainState(this.drivetrain, this.type);
    this.gear = this.drivetrain.gear;
    if (this.turret) this.turret.rotation.y = 0;
    this._clearDents();
    this.applyDamageTint();
  }

  repair(amount = null) {
    if (this.wrecked) return;
    this.health = amount == null ? this.maxHealth : Math.min(this.maxHealth, this.health + amount);
    if (amount == null) {
      this.flat = 0; // a full repair also replaces the tires
      this.drivetrain.engineTemp = 82;
      this.drivetrain.overheating = false;
      this.hoodAngle = this.trunkAngle = 0;
      this.damageZones = { front: 0, rear: 0, left: 0, right: 0, headL: false, headR: false, tailL: false, tailR: false };
      paintScars(this);
      if (this.fuelPct < 0.35) this.refuel();
    }
    if (this.health >= this.maxHealth * 0.9) this._clearDents();
    this.applyDamageTint();
  }

  /** Spike strips shred tires unless tracked or fitted with run-flat armored tires. */
  puncture(count = 2) {
    const g = this.game;
    if (this.wrecked || this.flooded || this.type.tracked || this.upgrades.tires >= 1 || g.time - this.puncturedAt < 1.2) return false;
    this.puncturedAt = g.time;
    this.flat = Math.min(4, this.flat + count);
    this.pullSide = Math.random() < 0.5 ? -1 : 1;
    g.fx?.sparks(this.x, 0.3, this.z, 10, 0xffd278);
    return true;
  }

  /** Repaints the live vehicle by swapping to the cached model for `colorHex`. */
  setPaint(colorHex) {
    if (colorHex == null || colorHex === this.color) return;
    this._clearDents();
    const prev = this.model;
    if(this.proxy){
      this.updateDistanceModel(false);
      this.proxy.geometry.dispose();
      this.proxy.removeFromParent();
      this.proxy=null;
    }
    this.color = colorHex;
    this.model = acquireModel(this.typeId, this.color);
    this.bodyMesh.geometry = this.model.body;
    if (this.turret && this.model.turret) this.turret.geometry = this.model.turret;
    if (this.glassMesh && this.model.glass) this.glassMesh.geometry = this.model.glass;
    if (this.plateMesh && this.model.plates) this.plateMesh.geometry = this.model.plates;
    if (this.headMesh && this.model.head) this.headMesh.geometry = this.model.head;
    if (this.tailMesh && this.model.tail) this.tailMesh.geometry = this.model.tail;
    if (this.revMesh && this.model.rev) this.revMesh.geometry = this.model.rev;
    if (this.indLMesh && this.model.indL) this.indLMesh.geometry = this.model.indL;
    if (this.indRMesh && this.model.indR) this.indRMesh.geometry = this.model.indR;
    releaseModel(prev);
    if (this.glbRig) this.glbRig.setPaint(this.color);
    if (this.owned) this.owned.color = this.color;
    this._syncSpoiler();
    this.applyDamageTint();
  }

  _syncSpoiler() {
    if (this.spoilerMesh) {
      this.tilt.remove(this.spoilerMesh);
      this.spoilerMesh.geometry.dispose();
      this.spoilerMesh = null;
    }
    const sg = spoilerGeometry(this.type, this.upgrades.spoiler, this.color);
    if (sg) {
      this.spoilerMesh = new THREE.Mesh(sg, this.bodyMat);
      this.spoilerMesh.castShadow = true;
      this.tilt.add(this.spoilerMesh);
    }
  }

  /** Applies tuning & visual customization (spoiler, rims, engine, brakes, run-flat tires). */
  applyUpgrades(raw) {
    this.upgrades = normalizeUpgrades(raw);
    if (this.upgrades.tires >= 1) this.flat = 0;
    if (this.owned) this.owned.upgrades = { ...this.upgrades };

    this._syncSpoiler();

    // Custom rim caps mounted on each wheel pivot
    this._clearRimCaps();
    const rimHex = RIM_COLORS[this.upgrades.rims];
    if (rimHex != null && !this.type.tracked && this.wheels.length) {
      const w = this.type.wheel;
      const r = w.r * 0.56;
      const thickness = w.w + 0.03;
      this.rimGeo = new THREE.CylinderGeometry(r, r, thickness, 10);
      this.rimGeo.rotateZ(Math.PI / 2);
      this.rimMat = new THREE.MeshStandardMaterial({
        color: rimHex,
        metalness: this.upgrades.rims === 'dark' ? 0.35 : 0.85,
        roughness: this.upgrades.rims === 'dark' ? 0.65 : 0.22,
      });
      for (const wh of this.wheels) {
        const cap = new THREE.Mesh(this.rimGeo, this.rimMat);
        wh.pivot.add(cap);
        this.rimCaps.push({ pivot: wh.pivot, mesh: cap });
      }
    }
  }

  _clearRimCaps() {
    for (const c of this.rimCaps) c.pivot.remove(c.mesh);
    this.rimCaps.length = 0;
    this.rimGeo?.dispose();
    this.rimMat?.dispose();
    this.rimGeo = null;
    this.rimMat = null;
  }

  applyQuality() {
    const high = settings.get('quality') === 'high';
    if (this.glbRig) {
      this.glbRig.applyQuality(this.game);
      this._syncGlbVisibility();
    }
    if (!!this.bodyMat.isMeshPhysicalMaterial === high) return;
    const previous = this.bodyMat;
    this.game.shadowRig?.unregisterMaterial(previous);
    this.bodyMat = this.game.assets.makeBodyMaterial(high);
    this.game.shadowRig?.registerMaterial(this.bodyMat);
    this.bodyMesh.material = this.bodyMat;
    if (this.turret) this.turret.material = this.bodyMat;
    previous.dispose();
    this.applyDamageTint();
  }

  applyDamageTint() {
    const M = this.game.assets.mat;
    if (this.wrecked) {
      this.bodyMat.color.setRGB(0.12, 0.11, 0.1);
    } else {
      const k = 0.52 + 0.48 * this.healthPct;
      this.bodyMat.color.setRGB(k, k * 0.98, k * 0.96);
    }
    const wantCrack = this.wrecked || this.healthPct < 0.58;
    if (this.glassMesh && wantCrack !== this._cracked) {
      this._cracked = wantCrack;
      this.glassMesh.material = wantCrack ? M.carGlassCracked : M.carGlass;
    }
    if (this.glbRig) this.glbRig.setDamageTint(this.healthPct, this.wrecked);
  }

  /** Crumple local body vertices inward near an impact point (only clones geo when damaged). */
  applyDent(lx, lz, strength) {
    if (this.typeId === 'motorcycle' || this.type.tracked) return;
    if (!this._dentGeo) {
      this._dentGeo = this.model.body.clone();
      this.bodyMesh.geometry = this._dentGeo;
    }
    const pos = this._dentGeo.attributes.position;
    const rad = 1.25;
    const maxPush = clamp(strength * 0.015, 0.04, 0.22);
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      if (vy < 0.25) continue;
      const d = Math.hypot(vx - lx, vz - lz);
      if (d > rad) continue;
      const w = (1 - d / rad) * (1 - d / rad) * maxPush;
      // Push inward toward vehicle centerline + slight vertical buckle
      pos.setXYZ(i, vx * (1 - w * 0.65), vy + (vy > 0.7 ? -w * 0.18 : w * 0.12), vz * (1 - w * 0.5));
    }
    pos.needsUpdate = true;
    this._dentGeo.computeVertexNormals();
  }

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
    if (this.wrecked || amount <= 0 || (this.driver === 'player' && this.game.cheats?.god)) return;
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
    g.fx.explosion(this.x, 0.8, this.z);
    g.audio.explosion(g.camera.position.distanceTo(this.group.position), this.group.position);
    g.cam.addShake(clamp(1.2 - g.camera.position.distanceTo(this.group.position) / 60, 0, 1));
    if (this.owned) { this.owned.health = 0; this.owned.destroyed = true; }
    this.applyDent(0, this.type.size[1] * 0.35, 16);
    this.applyDamageTint();
    this.siren = false;
    this.hazards = false;
    if (this.spoilerMesh || this.rimCaps.length || this.upgrades.engine || this.upgrades.brakes || this.upgrades.tires) {
      this.upgrades = normalizeUpgrades(null);
      this._syncSpoiler();
      this._clearRimCaps();
    }
    this.lightsOn = false;
    g.onExplosion(this.x, this.z, 7, 70, this, source);
    if (this.driver === 'player') g.vehicles.ejectPlayer(this, true);
    else if (this.driver === 'npc' || this.driver === 'cop' || this.driver === 'medic') this.driver = null;
    this.controls.throttle = this.controls.brake = this.controls.steer = 0;
    this.body.setLinvel({ x: this.vx * 0.5, y: 0, z: this.vz * 0.5 }, true);
    this.body.setLinearDamping(1.5);
    g.events.emit('vehicleWrecked', this, source);
  }

  onImpact(dv, dvx = 0, dvz = 0) {
    const g = this.game;
    if (dv > 12 && this.driver === 'player') {
      g.player.takeDamage((dv - 12) * 1.5, 'crash', this.x - dvx, this.z - dvz);
    }
    const dmg = Math.pow(Math.max(0, dv - 4.5), 1.15) * 2.2 * (this.type.hp >= 140 ? 0.8 : 1);
    this.damage(dmg, g.vehicles.lastImpactSource);

    // Compute approximate local impact corner from impulse direction
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const lf = -(dvx * sy + dvz * cy);
    const lr = -(-dvx * cy + dvz * sy);
    const hl = this.type.size[1] * 0.48, hw = this.type.size[0] * 0.48;
    const len = Math.hypot(lf, lr) || 1;
    const lx = clamp((lr / len) * hw, -hw, hw);
    const lz = clamp((lf / len) * hl, -hl, hl);
    if (dv > 6) this.applyDent(lx, lz, dv);

    // Directional damage zones (front / rear / left / right) & specific lamp breakage
    const sx = this.x + sy * lz - cy * lx;
    const sz = this.z + cy * lz + sy * lx;
    if (dv > 7.5 && this.damageZones) {
      const amt = clamp((dv - 6) * 0.08, 0.06, 0.45);
      if (lz > hl * 0.35) {
        this.damageZones.front = Math.min(1, this.damageZones.front + amt);
        if (dv > 11.5) {
          if (lx >= 0) this.damageZones.headL = true;
          if (lx <= 0) this.damageZones.headR = true;
          g.effects?.addDebris?.(sx, this.group.position.y + 0.72, sz, 6, 0xd8ecff, Math.min(8, dv * 0.45));
        }
        if (this.damageZones.front > 0.55) this.hoodAngle = Math.min(0.28, this.hoodAngle + 0.14);
      } else if (lz < -hl * 0.35) {
        this.damageZones.rear = Math.min(1, this.damageZones.rear + amt);
        if (dv > 11.5) {
          if (lx >= 0) this.damageZones.tailL = true;
          if (lx <= 0) this.damageZones.tailR = true;
          g.effects?.addDebris?.(sx, this.group.position.y + 0.72, sz, 5, 0xcc2222, Math.min(7, dv * 0.4));
        }
        if (this.damageZones.rear > 0.55) this.trunkAngle = Math.min(0.24, this.trunkAngle + 0.12);
      } else if (lx > 0) {
        this.damageZones.left = Math.min(1, this.damageZones.left + amt);
        if (dv > 12) g.effects?.addDebris?.(sx, this.group.position.y + 0.65, sz, 4, this.color, Math.min(6, dv * 0.38));
      } else {
        this.damageZones.right = Math.min(1, this.damageZones.right + amt);
        if (dv > 12) g.effects?.addDebris?.(sx, this.group.position.y + 0.65, sz, 4, this.color, Math.min(6, dv * 0.38));
      }
      paintScars(this);
      if (this.damageZones.front > 0.7 && this.drivetrain) {
        this.drivetrain.engineTemp = Math.min(122, this.drivetrain.engineTemp + 9);
      }
    }
    g.fx.sparks(sx, 0.65, sz, Math.min(12, Math.floor(dv * 1.2)), 0xffd070);
    this.suspVel -= Math.min(2.6, dv * 0.18);
    if (g.audio.ok) {
      impactPosition.set(sx, this.group.position.y + 0.65, sz);
      const cameraDistance = g.camera.position.distanceTo(impactPosition);
      if (cameraDistance < 120) {
        const surface = g.layout.surfaceAt(sx, sz);
        let material = surface === 'asphalt' ? 'concrete' : surface;
        g.physics.world.contactPairsWith(this.collider, (other) => {
          const group = other.collisionGroups() >>> 16;
          if (group & (G_VEHICLE | G_PROP)) material = 'metal';
        });
        g.audio.crash(Math.min(1, dv / 18), cameraDistance, material, impactPosition);
      }
    }
    if (this.driver === 'player') g.cam.addImpact?.(Math.min(1, dv / 14)) || g.cam.addShake(Math.min(1, dv / 15));
    g.events.emit('vehicleImpact', this, dv);
  }

  // ---- physics ------------------------------------------------------------------
  flood() {
    const g = this.game;
    this.flooded = this.wrecked = true;
    this.wreckTimer = 15;
    this.lightsOn = this.siren = false;
    this.health = 0;
    if (this.owned) { this.owned.health = 0; this.owned.destroyed = true; }
    this.body.setEnabled(false); // The planar car collider would block swimmers.
    g.fx.waterSplash(this.x, .12, this.z, 2);
    if (this.driver === 'player') {
      g.vehicles.ejectPlayer(this, false);
      g.hud?.toast('Engine flooded · Swim back to shore', 'warn', 2400);
    }
    this.driver = null;
    this.speed = this.latSpeed = this.vx = this.vz = 0;
    g.events.emit('vehicleWrecked', this, 'water');
  }

  prePhysics(dt) {
    if (!this.active || this.kinematic || this.flooded) return;
    if (!this.wrecked && this.game.layout.waterDepthAt(this.x,this.z) >= SWIM_DEPTH) {
      this.flood();
      return;
    }
    const b = this.body;
    const v = b.linvel();
    if (this.impactCd > 0) this.impactCd -= dt;
    if (this.scrapeCd > 0) this.scrapeCd -= dt;
    const dvx = v.x - this.lastVx, dvz = v.z - this.lastVz;
    const dv = Math.hypot(dvx, dvz);
    if (dv > 4.5 && this.impactCd <= 0 && !this.wrecked) {
      this.impactCd = 0.2;
      this.onImpact(dv, dvx, dvz);
    } else if (dv > 1.8 && dv <= 4.5 && this.scrapeCd <= 0 && Math.hypot(v.x, v.z) > 4 && !this.wrecked) {
      // Scrape sparks on glancing wall/curb rubs
      this.scrapeCd = 0.14;
      this.game.fx.sparks(this.x, 0.55, this.z, 3, 0xffd278);
    }

    const q = b.rotation();
    this.yaw = 2 * Math.atan2(q.y, q.w);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const c = this.controls;
    const driven = this.driver !== null && !this.wrecked;
    let nvx = v.x, nvz = v.z;

    if (driven) {
      const T = applyPerformanceSpec(this.tunedSpec, this.type, this.upgrades);
      const fwdNow = v.x * sy + v.z * cy;
      const latNow = -v.x * cy + v.z * sy;
      const accLong = clamp((fwdNow - this._fixedPrevFwd) / Math.max(dt, 1 / 120), -18, 18);
      const accLat = clamp(b.angvel().y * fwdNow, -18, 18);
      this._fixedPrevFwd = fwdNow;
      this._fixedPrevLat = latNow;

      const p = this.game.player;
      const nearPlayer = this.driver === 'player' || (p && ((this.x - p.x) ** 2 + (this.z - p.z) ** 2) < 42 * 42);
      if (nearPlayer && !this.type.tracked) {
        stepSuspension(this.suspension, this, this.game.layout, this.game.physics, this.game.env, dt, this.driver === 'player', accLong, accLat);
      }

      const surf = this.game.layout.surfaceAt(this.x, this.z);
      const localWet = nearPlayer && !this.type.tracked
        ? this.suspension.avgWetness
        : (this.game.env.localWetnessAt ? this.game.env.localWetnessAt(this.x, this.z) : this.game.env.wetF);

      const opts = this._driveOpts;
      opts.grade = nearPlayer && !this.type.tracked ? this.suspension.grade : 0;
      opts.wheelGrip = nearPlayer && !this.type.tracked ? this.suspension.gripFactor : 1;
      opts.handlingMode = settings.get('handlingMode') || 'realistic';
      opts.infiniteFuel = this.driver !== 'player' || !!this.game.cheats?.god;

      const drive = integrateDrive(this.driveStep, T, c, fwdNow, latNow,
        b.angvel().y, surf, localWet, this.healthPct, dt, this.flat, this.pullSide,
        this.driver === 'player' || nearPlayer ? this.drivetrain : null, opts);
      this.braking = drive.braking;
      if (drive.gear != null) this.gear = drive.gear;
      nvx = sy * drive.forward - cy * drive.lateral;
      nvz = cy * drive.forward + sy * drive.lateral;
      b.setAngvel({ x: 0, y: drive.yawRate, z: 0 }, true);
      b.setLinearDamping(0.04);

      if (surf === 'water') {
        nvx *= Math.exp(-1.5 * dt); nvz *= Math.exp(-1.5 * dt);
        this.damage(5 * dt);
      }
      b.setLinvel({ x: nvx, y: 0, z: nvz }, true);
    } else if (!this.wrecked) {
      b.setLinearDamping(1.8);
      b.setAngularDamping(2.8);
      // Cool engine slowly when parked / idling without driver
      this.drivetrain.rpm = damp(this.drivetrain.rpm, this.drivetrain.idleRpm, 5, dt);
      this.drivetrain.rpmNorm = 0;
      this.drivetrain.load = 0;
      this.drivetrain.engineTemp = damp(this.drivetrain.engineTemp, 45, 0.04, dt);
      if (this.drivetrain.engineTemp < 105) this.drivetrain.overheating = false;
    }
    this.lastVx = nvx;
    this.lastVz = nvz;
  }

  postPhysics() {
    if (!this.active || this.kinematic || this.flooded) return;
    const t = this.body.translation();
    const v = this.body.linvel();
    this.x = t.x; this.z = t.z;
    this.vx = v.x; this.vz = v.z;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    this.speed = v.x * sy + v.z * cy;
    this.latSpeed = -v.x * cy + v.z * sy;
    this.yawRate = this.body.angvel().y;
  }

  kinematicStep(dt) {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    this.vx = sy * this.speed;
    this.vz = cy * this.speed;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.latSpeed = 0;
    this.body.setNextKinematicTranslation({ x: this.x, y: 0, z: this.z });
    this.body.setNextKinematicRotation({ x: 0, y: Math.sin(this.yaw / 2), z: 0, w: Math.cos(this.yaw / 2) });
  }

  // One mesh and one draw call for distant traffic, including tyres and glass.
  updateDistanceModel(far) {
    if(far && !this.proxy){
      const b=new GeoBuilder(),[w,l]=this.type.size;
      const h=this.type.half[1]*2;
      b.box(0,.25+h*.24,0,w,h*.48,l,this.color);
      b.box(0,.25+h*.61,-l*.05,w*.87,h*.29,l*.65,0x344959);
      b.box(0,.25+h*.78,-l*.05,w*.87,.09,l*.65,this.color);
      for(const z of [-.32,.32])b.box(0,.22,l*z,w+.03,.44,.57,0x292b2f);
      this.proxy=new THREE.Mesh(b.build(),this.game.assets.mat.vertex);
      this.group.add(this.proxy);
    }
    if(!this.proxy || this.proxy.visible===far && this.tilt.visible!==far)return;
    this.proxy.visible=far;
    this.tilt.visible=!far;
    for(const wheel of this.wheels)wheel.pivot.visible=!far;
  }

  // ---- visuals, suspension, 4-channel lights & pooled FX ---------------------
  update(dt, camPos) {
    if (!this.active) return;
    const g = this.game;
    const sh = getShared();
    const dx = this.x - camPos.x, dz = this.z - camPos.z;
    const d2 = dx * dx + dz * dz;
    const vis = d2 < g.drawDistanceSq || this.driver === 'player';
    this.group.visible = vis;
    this.updateDistanceModel(vis && this.pooled && this.driver==='npc' && !this.wrecked &&
      this.typeId!=='motorcycle' && d2>(g.input?.touch ? 75**2 : 105**2));
    if (this.wrecked) {
      this.wreckTimer -= dt;
      this.burnT += dt;
    }

    const ground = g.layout.groundY(this.x, this.z);
    const gy = this.flooded ? Math.max(ground, this.lastGroundY - dt * 1.5) : ground;
    if (this.proxy?.visible){
      this.beam.visible=this.brakePool.visible=false;
      this.group.position.set(this.x,gy,this.z);
      this.group.rotation.y=this.yaw;
      this.lastGroundY=gy;
      return;
    }
    if (!vis && !this.wrecked) {
      this.group.position.set(this.x, gy, this.z);
      this.group.rotation.y = this.yaw;
      this.lastGroundY = gy;
      return;
    }

    const T = this.type;
    const sp = Math.abs(this.speed);

    // 1. Simulated gear (use real drivetrain gear for driven dynamic vehicles; simple estimate for kinematic traffic)
    if (this.kinematic || this.driver === null) {
      if (this.speed < -0.4) this.gear = 'R';
      else this.gear = clamp(1 + Math.floor((sp / T.maxSpeed) * 5), 1, 5);
    } else {
      this.gear = this.drivetrain.gear;
    }
    if (this.flat && sp > 4 && vis) {
      this.rimT = (this.rimT || 0) - dt;
      if (this.rimT <= 0) {
        this.rimT = 0.11;
        g.fx?.sparks(this.x - Math.sin(this.yaw) * T.size[1] * 0.3, 0.22, this.z - Math.cos(this.yaw) * T.size[1] * 0.3, 2, 0xffc060);
      }
    }

    // 2. Suspension heave spring-damper (curb hops + off-road washboard bumps + per-wheel probes)
    const surf = g.layout.surfaceAt(this.x, this.z);
    const stepDelta = gy - this.lastGroundY;
    this.lastGroundY = gy;
    if (Math.abs(stepDelta) > 0.02 && sp > 1) this.suspVel -= stepDelta * 9.5;
    if ((surf === 'sand' || surf === 'grass') && sp > 3) {
      this.suspVel += Math.sin(g.time * 22 + this.id) * 0.45 * clamp(sp / 15, 0, 1) * dt * 10;
    }
    const springF = -T.suspStiff * this.suspY - T.suspDamp * this.suspVel;
    this.suspVel += springF * dt;
    this.suspY = clamp(this.suspY + this.suspVel * dt, -0.12, 0.14);

    this.group.position.set(this.x, gy, this.z);
    this.group.rotation.y = this.yaw;

    // 3. Separate wheel spin, steering & individual wheel suspension travel
    const steerTarget = -this.controls.steer * 0.52;
    this.steerVis = damp(this.steerVis, steerTarget, 12, dt);
    this.wheelSpin += (this.speed / T.wheel.r) * dt;
    const usePerWheel = !this.kinematic && !T.tracked && this.driver !== null && this.suspension.wheels.length === this.wheels.length;
    for (let wi = 0; wi < this.wheels.length; wi++) {
      const w = this.wheels[wi];
      if (T.tracked) {
        w.mesh.rotation.x += (this.speed - this.yawRate * w.px) * dt / T.wheel.r;
      } else {
        w.pivot.rotation.y = w.front ? this.steerVis : 0;
        w.mesh.rotation.x = this.wheelSpin;
        const baseY = T.wheel.r + (T.wheel.lift ?? 0);
        w.pivot.position.y = usePerWheel ? baseY + this.suspension.wheels[wi].wheelOffsetY : baseY;
      }
    }

    // 4. Suspension body roll, acceleration squat & brake dive (blended with 4-wheel attitude)
    const acc = (this.speed - this.prevSpeed) / Math.max(dt, 0.001);
    this.prevSpeed = this.speed;
    const rollMax = this.typeId === 'motorcycle' ? 0.58 : 0.16;
    const dynRoll = clamp(this.yawRate * this.speed * -T.rollFactor, -rollMax, rollMax);
    const wheelRoll = usePerWheel && this.typeId !== 'motorcycle' ? this.suspension.roll : 0;
    const tiltTarget = clamp(dynRoll + wheelRoll, -rollMax, rollMax);
    this.lean = damp(this.lean, tiltTarget, 8, dt);
    const dynPitch = clamp(-acc * T.pitchFactor, -0.065, 0.065);
    const wheelPitch = usePerWheel ? this.suspension.pitch * 0.7 : 0;
    this.pitchVis = damp(this.pitchVis, clamp(dynPitch + wheelPitch, -0.085, 0.085), 8, dt);
    this.tilt.position.y = usePerWheel ? clamp(this.suspY * 0.55 + this.suspension.heave * 0.85, -0.13, 0.15) : this.suspY;
    this.tilt.rotation.z = this.lean;
    this.tilt.rotation.x = this.pitchVis;

    // 5. 4-channel lighting: headlights, taillights + brake boost, reverse, indicators
    const lampOn = g.env.lampF > 0.25 || g.env.fogF > 0.32 || g.env.rainF > 0.24;
    const activeDriver = this.driver !== null && !this.wrecked;
    const lit = activeDriver && lampOn;
    if (this.headMesh) this.headMesh.material = lit ? sh.headOn : sh.headOff;
    if (this.tailMesh) {
      const brakingNow = activeDriver && (this.braking || (this.kinematic && this.speed < 0.5));
      this.brakePool.visible = brakingNow && (lampOn || g.env.wetF > 0.35) && d2 < 40 * 40;
      this.tailMesh.material = brakingNow ? sh.tailBrake : lit ? sh.tailDim : sh.tailOff;
    }
    if (this.revMesh) this.revMesh.visible = activeDriver && this.speed < -0.4;
    const blink = Math.floor(g.time * 3.2) % 2 === 0;
    const steerSig = activeDriver ? (this.aiData?.signal ?? this.controls.steer) : 0;
    const hazardOn = this.hazards && !this.wrecked;
    if (this.indLMesh) this.indLMesh.visible = !this.glbRig?.root.visible && blink && (hazardOn || steerSig < -0.45);
    if (this.indRMesh) this.indRMesh.visible = !this.glbRig?.root.visible && blink && (hazardOn || steerSig > 0.45);

    // Animate Blender sedan moving parts (doors, hood, trunk, steering wheel, wipers, lights)
    if (this.glbRig) {
      this._syncGlbVisibility();
      const parts = this.glbRig.parts;
      for (const k of ['fl', 'fr', 'rl', 'rr']) {
        this.doorAngles[k] = damp(this.doorAngles[k], this.doorTargets[k], 10, dt);
      }
      if (parts.doorFL) parts.doorFL.rotation.y = this.doorAngles.fl;
      if (parts.doorFR) parts.doorFR.rotation.y = -this.doorAngles.fr;
      if (parts.doorRL) parts.doorRL.rotation.y = this.doorAngles.rl;
      if (parts.doorRR) parts.doorRR.rotation.y = -this.doorAngles.rr;
      if (parts.hood) parts.hood.rotation.x = -this.hoodAngle;
      if (parts.trunk) parts.trunk.rotation.x = this.trunkAngle;
      if (parts.steeringWheel) parts.steeringWheel.rotation.z = -this.steerVis * 2.5;
      const rainNeed = activeDriver ? Math.max(g.env.rainF, g.env.wetF > 0.4 && sp > 12 ? 0.2 : 0) : 0;
      if (rainNeed > 0.08) {
        this._wiperPhase += dt * (2.6 + g.env.rainF * 2.5 + g.env.stormF * 2.5);
        this.wiperAngle = (1 - Math.cos(this._wiperPhase)) * 0.72;
      } else {
        this.wiperAngle = damp(this.wiperAngle, 0, 6, dt);
      }
      if (parts.wiperL) parts.wiperL.rotation.z = -this.wiperAngle;
      if (parts.wiperR) parts.wiperR.rotation.z = -this.wiperAngle;
      const brakingNow = activeDriver && (this.braking || (this.kinematic && this.speed < 0.5));
      this.glbRig.setLights({
        lit,
        braking: brakingNow,
        reverse: activeDriver && this.speed < -0.4,
        indL: blink && (hazardOn || steerSig < -0.45),
        indR: blink && (hazardOn || steerSig > 0.45),
        brokenHeadL: this.damageZones.headL,
        brokenHeadR: this.damageZones.headR,
        brokenTailL: this.damageZones.tailL,
        brokenTailR: this.damageZones.tailR,
      });
    }

    this.lightsOn = lit;
    const realSpotOnPlayer = this.driver === 'player' && g.renderer && settings.get('quality') !== 'low';
    this.beam.visible = lit && !realSpotOnPlayer && d2 < 90 * 90;
    if (this.headCone) {
      this.headCone.visible = lit && settings.get('quality') !== 'low' && (this.driver === 'player' || d2 < 55 * 55);
    }

    if (this.sirenR && this.siren && !this.wrecked) {
      const ph = Math.floor(g.time * 7.5) % 2;
      this.sirenR.visible = ph === 0;
      this.sirenB.visible = ph === 1;
    } else if (this.sirenR) {
      this.sirenR.visible = this.sirenB.visible = false;
    }

    // 6. Pooled driving FX (tire smoke, skid marks, off-road dust, water splash, exhaust)
    if (activeDriver && d2 < 85 * 85) {
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      this.fxT -= dt;
      const slipping = (Math.abs(this.latSpeed) > 3.2 && sp > 5) || (this.controls.handbrake && sp > 4.5);
      if (this.fxT <= 0) {
        if (surf === 'water' && sp > 2) {
          this.fxT = 0.07;
          g.fx.waterSplash(this.x, 0.14, this.z, clamp(sp / 12, 0.5, 1.5));
        } else if (surf === 'asphalt' && (g.env.localWetnessAt ? g.env.localWetnessAt(this.x, this.z) : g.env.wetF) > 0.25 && (sp > 7 || slipping)) {
          const localWet = g.env.localWetnessAt ? g.env.localWetnessAt(this.x, this.z) : g.env.wetF;
          this.fxT = 0.14 - 0.08 * clamp(sp / 26, 0, 1);
          for (const w of this.wheels) {
            if (w.rear) g.fx.spray(this.x + sy * w.pz + cy * w.px, gy + 0.08,
              this.z + cy * w.pz - sy * w.px, this.vx, this.vz, localWet);
          }
        } else if (slipping) {
          this.fxT = 0.045;
          const intensity = clamp(Math.abs(this.latSpeed) / 9 + (this.controls.handbrake ? 0.5 : 0), 0.4, 1.2);
          for (const w of this.wheels) {
            if (!w.rear) continue;
            const wx = this.x + sy * w.pz + cy * w.px;
            const wz = this.z + cy * w.pz - sy * w.px;
            if (surf === 'asphalt' || surf === 'concrete') {
              g.effects?.addSkid(wx, gy + 0.02, wz, this.yaw, T.wheel.w * 0.9, clamp(sp * 0.08, 0.65, 1.4));
              g.fx.tireSmoke(wx, gy + 0.12, wz, this.vx, this.vz, intensity);
            } else if (surf === 'sand' || surf === 'grass') {
              g.fx.dust(wx, gy + 0.12, wz, -this.vx * 0.15, -this.vz * 0.15);
            }
          }
        } else if ((surf === 'sand' || surf === 'grass') && sp > 6) {
          this.fxT = 0.12;
          const wx = this.x - sy * (T.size[1] * 0.38);
          const wz = this.z - cy * (T.size[1] * 0.38);
          g.fx.dust(wx, gy + 0.12, wz, -this.vx * 0.15, -this.vz * 0.15);
        }
      }
      // Subtle exhaust puffs
      this.exhaustT -= dt;
      if (this.exhaustT <= 0 && T.exhaust) {
        this.exhaustT = this.controls.throttle > 0 ? 0.16 : 0.42;
        const [ex, ey, ez] = T.exhaust;
        const wx = this.x + sy * ez + cy * ex;
        const wz = this.z + cy * ez - sy * ex;
        g.fx.exhaust(wx, gy + ey, wz, -sy * 1.4, -cy * 1.4);
      }
    }

    // 7. Damage smoke / fire (and light radiator steam during roadside breakdowns or overheating)
    const breakdownSteam = !this.wrecked && ((this.hazards && !!this.aiData?.breakdown) || this.drivetrain.overheating);
    if (!this.extinguished && !this.flooded && d2 < 120 * 120 && (this.healthPct < 0.35 || this.wrecked || breakdownSteam)) {
      this.smokeT -= dt;
      if (this.smokeT <= 0) {
        this.smokeT = this.wrecked ? 0.07 : this.healthPct < 0.18 ? 0.1 : breakdownSteam ? 0.28 : 0.2;
        const fx = this.x + Math.sin(this.yaw) * T.size[1] * 0.3;
        const fz = this.z + Math.cos(this.yaw) * T.size[1] * 0.3;
        g.fx.smoke(fx, gy + 1.0, fz, this.wrecked ? 0.12 : this.drivetrain.overheating ? 0.85 : breakdownSteam ? 0.22 : 0.5);
        if (this.wrecked || this.healthPct < 0.15) g.fx.fire(fx, gy + 0.9, fz);
      }
    }
  }

  dispose() {
    this._disposed = true;
    const g = this.game;
    this.glbRig?.dispose(g);
    this.glbRig = null;
    g.physics.owners.delete(this.collider.handle);
    g.physics.remove(this.body);
    this.group.removeFromParent();
    g.shadowRig?.unregisterMaterial(this.bodyMat);
    this.proxy?.geometry.dispose();
    this.bodyMat.dispose();
    if (this.spoilerMesh) {
      this.tilt.remove(this.spoilerMesh);
      this.spoilerMesh.geometry.dispose();
      this.spoilerMesh = null;
    }
    this._clearRimCaps();
    this._clearDents();
    releaseModel(this.model);
    this.beam.removeFromParent();
  }
}
