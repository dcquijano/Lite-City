import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder.js';
import { clamp, damp, lerp } from '../utils/math.js';
import { buildCharacterGeometry, createRigSkeleton, getCharacterClips, NPC_VARIANTS } from './CharacterRig.js';

export { NPC_VARIANTS };
export const SKIN_TONES = [0xf1c8a5, 0xe0ac86, 0xc68a64, 0x9a6a46, 0x6f4a30];
export const DEFAULT_OUTFIT = {
  skin: 0xe0ac86, hair: 0x2b1d14, shirt: 0xf2f2f2, pants: 0x2f4d80, shoes: 0x1c1c1c,
  hat: 'none', hatColor: 0xcc2222, style: 'tee', hairStyle: 'short', shorts: false, backpack: false,
};

export const PARAMEDIC_OUTFIT = {
  ...DEFAULT_OUTFIT, skin: 0x9a6a46, hair: 0x191922, style: 'paramedic',
  shirt: 0x0c5565, pants: 0x153446, shoes: 0x182027, boots: true,
  hat: 'cap', hatColor: 0x10435a,
};

const gunCache = new Map();
const oliveColor = (hex) => hex;

export function gunGeometry(kind) {
  if (gunCache.has(kind)) return gunCache.get(kind);
  const b = new GeoBuilder();
  const dark = 0x1a1c20, metal = 0x454a52, wood = 0x7a5030;
  // Authored in HandR bone space: barrel points along local -y (so raising ForeArmR/UpperArmR -90deg aims forward +z)
  if (kind === 'pistol') {
    b.box(0, -0.14, 0.04, 0.042, 0.24, 0.065, dark);
    b.box(0, -0.02, -0.02, 0.04, 0.065, 0.11, metal);
    b.box(0, -0.14, 0.068, 0.036, 0.22, 0.022, metal);
  } else if (kind === 'smg') {
    b.box(0, -0.36, 0.04, 0.056, 0.42, 0.09, dark);
    b.box(0, -0.04, -0.04, 0.048, 0.08, 0.14, metal);
    b.box(0, -0.24, -0.06, 0.032, 0.06, 0.16, dark); // magazine
    b.box(0, -0.45, 0.04, 0.026, 0.12, 0.026, metal); // barrel
  } else if (kind === 'rifle') {
    const olive = 0x76744e;
    b.box(0, 0.043, 0.024, 0.052, 0.24, 0.098, olive); // stock
    b.box(0, 0.28, 0.024, 0.06, 0.026, 0.115, dark);
    b.box(0, -0.218, 0.044, 0.062, 0.27, 0.088, metal);
    b.box(0, -0.015, -0.047, 0.043, 0.058, 0.105, dark);
    b.box(0, -0.172, -0.066, 0.04, 0.081, 0.158, dark);
    b.box(0, -0.454, 0.048, 0.065, 0.24, 0.076, olive);
    b.box(0, -0.61, 0.048, 0.023, 0.18, 0.023, dark);
    b.box(0, -0.629, 0.048, 0.037, 0.046, 0.037, metal);
    b.box(0, -0.094, 0.113, 0.044, 0.11, 0.055, dark); // sight
  } else if (kind === 'shotgun') {
    b.box(0, -0.42, 0.05, 0.044, 0.68, 0.046, metal);
    b.box(0, -0.26, 0.015, 0.065, 0.26, 0.065, wood); // pump grip
    b.box(0, 0.02, 0.0, 0.065, 0.22, 0.095, wood); // stock
  } else if (kind === 'minigun') {
    const gunmetal = 0x2d333b, brass = 0xd8a642;
    b.box(0, -0.08, 0.04, 0.13, 0.28, 0.14, dark); // receiver housing
    b.box(0.08, -0.06, -0.04, 0.10, 0.14, 0.16, oliveColor(0x3a4834)); // ammo drum
    b.box(0.06, -0.06, 0.02, 0.06, 0.05, 0.06, brass); // belt feed
    // Rotary multi-barrel cluster
    for (const [bx, bz] of [[0.032, 0.065], [-0.032, 0.065], [0.032, 0.015], [-0.032, 0.015]]) {
      b.cyl(bx, -0.44, bz, 0.016, 0.016, 0.56, 6, gunmetal);
    }
    b.cyl(0, -0.56, 0.04, 0.055, 0.055, 0.04, 8, metal); // barrel clamp collar
  } else if (kind === 'bazooka') {
    const od = 0x45583a, warhead = 0xb53024;
    b.cyl(0, -0.18, 0.06, 0.072, 0.072, 1.06, 10, od); // main launch tube
    b.cyl(0, 0.34, 0.06, 0.088, 0.074, 0.12, 10, dark); // rear exhaust flare
    b.cyl(0, -0.70, 0.06, 0.086, 0.072, 0.10, 10, dark); // front blast bell
    b.cyl(0, -0.78, 0.06, 0.042, 0.056, 0.14, 8, warhead); // visible rocket tip
    b.box(0, -0.18, -0.03, 0.045, 0.06, 0.12, dark); // forward grip
    b.box(0.075, -0.34, 0.08, 0.04, 0.14, 0.06, metal); // optic sight
  } else if (kind === 'plasma') {
    const hull = 0xdce4ee, core = 0x26e8ff, navy = 0x1e2b3c;
    b.box(0, -0.22, 0.04, 0.072, 0.62, 0.11, navy); // core frame
    b.box(0, -0.16, 0.07, 0.082, 0.44, 0.065, hull); // sleek white upper shroud
    b.box(0, -0.36, 0.045, 0.086, 0.32, 0.035, core); // glowing plasma rail coils
    b.box(0, -0.02, -0.045, 0.045, 0.09, 0.13, core); // energy cell
    b.box(0, -0.12, 0.125, 0.042, 0.16, 0.045, navy); // holo sight
  } else if (kind === 'bat') {
    b.cyl(0, -0.68, 0.01, 0.038, 0.024, 0.48, 7, 0xc79858);
    b.cyl(0, -0.2, 0.01, 0.024, 0.018, 0.22, 7, 0x5c3c22);
  }
  const g = b.build();
  gunCache.set(kind, g);
  return g;
}

/**
 * Rigged humanoid (17-bone THREE.SkinnedMesh, 1 draw call) with a
 * THREE.AnimationMixer crossfade state machine, head look-at, weapon socket,
 * and 3-tier distance LOD.
 */
export class CharacterModel {
  constructor(assets, outfit = {}) {
    this.mat = assets.mat.vertex;
    this.outfit = { ...DEFAULT_OUTFIT, ...outfit };
    this.group = new THREE.Group();

    const { bones, skeleton, rootBone } = createRigSkeleton();
    this.bones = bones;
    this.skeleton = skeleton;
    this.rootBone = rootBone;
    // Legacy bone aliases for external pose overrides
    this.armL = bones[5];
    this.armR = bones[7];
    this.headBone = bones[4];
    this.neckBone = bones[3];
    this.headPose = this.headBone.quaternion.clone();
    this.neckPose = this.neckBone.quaternion.clone();
    this.handR = bones[13];

    const geo = buildCharacterGeometry(this.outfit);
    this._geo = geo;
    this.mesh = new THREE.SkinnedMesh(geo, assets.mat.character || this.mat);
    this.mesh.add(rootBone);
    this.mesh.bind(skeleton);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false; // animated vertices move relative to rest pose
    this.group.add(this.mesh);

    // Build height/width variation from variant preset
    const bScale = this.outfit.build || [1, 1];
    this.mesh.scale.set(bScale[0], bScale[1], bScale[0]);

    // Weapon socket attached to right hand bone
    this.weaponMesh = new THREE.Mesh(undefined, this.mat);
    this.weaponMesh.visible = false;
    this.weaponMesh.castShadow = true;
    this.handR.add(this.weaponMesh);
    this.weaponKind = 'none';

    // AnimationMixer & clip actions
    this.mixer = new THREE.AnimationMixer(this.mesh);
    const clips = getCharacterClips();
    this.actions = {};
    for (const [k, clip] of Object.entries(clips)) {
      const act = this.mixer.clipAction(clip);
      const gesture = ['greet', 'checkWatch', 'stretch', 'wipeBrow'].includes(k);
      if (gesture || ['death', 'jumpStart', 'jumpLand', 'hit', 'enterVeh', 'reload', 'walkStart', 'turnSharp', 'sprintStop', 'climbCurb', 'stumble'].includes(k) || k.startsWith('melee')) {
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
      }
      this.actions[k] = act;
    }
    this.curState = 'idle';
    this.actions.idle.play();

    this.aimBlend = 0;
    this.lookYaw = 0;
    this.lookPitch = 0;
    this._lodAcc = 0;
    this._lastMeleeSeq = -1;
    this._lastHitSeq = -1;
  }

  setOutfit(outfit) {
    this.outfit = { ...this.outfit, ...outfit };
    const next = buildCharacterGeometry(this.outfit);
    if (this._geo) this._geo.dispose();
    this._geo = next;
    this.mesh.geometry = next;
    const bScale = this.outfit.build || [1, 1];
    this.mesh.scale.set(bScale[0], bScale[1], bScale[0]);
  }

  setWeapon(kind) {
    if (kind === this.weaponKind) return;
    this.weaponKind = kind;
    if (kind === 'none' || kind === 'fist') {
      this.weaponMesh.visible = false;
      return;
    }
    this.weaponMesh.geometry = gunGeometry(kind);
    this.weaponMesh.visible = true;
  }

  _switchState(next, fade = 0.16, forceRestart = false) {
    if (next === this.curState && !forceRestart) return;
    const prevAct = this.actions[this.curState];
    const nextAct = this.actions[next];
    if (!nextAct) return;
    nextAct.reset().setEffectiveWeight(1).play();
    if (prevAct && prevAct !== nextAct) {
      prevAct.crossFadeTo(nextAct, fade, false);
    }
    this.curState = next;
  }

  /**
   * st: {
   *   speed, air, jumpPhase('start'|'air'|'land'|null), crouch, aim, sprint,
   *   attack(-1..1), attackKind('punch'|'swing'), meleeCombo(0|1|2), meleeSeq,
   *   reloading, recoil, hitT, hitSeq, dead, ride, drive, entering,
   *   gesture, gait, stridePhase, armsUp, lookYaw, lookPitch, lod(0=full, 1=mid 15Hz, 2=far frozen)
   * }
   */
  update(dt, st = {}) {
    const lod = st.lod || 0;
    if (lod >= 2 && !st.dead) return; // far LOD: skip mixer updates completely
    let stepDt = dt;
    if (lod === 1 && !st.dead) {
      this._lodAcc += dt;
      if (this._lodAcc < 0.065) return; // mid-range ~15 Hz throttle
      stepDt = this._lodAcc;
      this._lodAcc = 0;
    }

    const speed = st.speed || 0;
    const twoHand = this.weaponKind === 'smg' || this.weaponKind === 'shotgun' || this.weaponKind === 'rifle'
      || this.weaponKind === 'minigun' || this.weaponKind === 'bazooka' || this.weaponKind === 'plasma';
    const ranged = this.weaponKind === 'pistol' || twoHand;

    // 1. State machine selection (priority order)
    let desired = 'idle';
    let fade = 0.16;
    let forceRestart = false;
    let timeScale = 1;

    if (st.dead) {
      desired = 'death';
      fade = 0.12;
    } else if (st.swim) {
      desired = st.dive ? 'dive' : speed > .3 ? 'swim' : 'tread';
      timeScale = st.sprint ? 1.35 : 1;
      fade = .25;
    } else if (st.dance) {
      desired = st.dance === 2 ? 'wave' : 'dance';
      fade = 0.24;
    } else if (st.ride) {
      desired = 'ride';
      fade = 0.14;
    } else if (st.drive) {
      desired = 'drive';
      fade = 0.14;
    } else if (st.entering) {
      desired = 'enterVeh';
      fade = 0.1;
    } else if (st.hitT > 0) {
      desired = 'hit';
      fade = 0.07;
      if (st.hitSeq != null && st.hitSeq !== this._lastHitSeq) {
        this._lastHitSeq = st.hitSeq;
        forceRestart = true;
      }
    } else if (st.attack >= 0) {
      desired = st.attackKind === 'swing' ? 'meleeSwing' : (st.meleeCombo % 2 === 1 ? 'melee2' : 'melee1');
      fade = 0.06;
      if (st.meleeSeq != null && st.meleeSeq !== this._lastMeleeSeq) {
        this._lastMeleeSeq = st.meleeSeq;
        forceRestart = true;
      }
    } else if (st.reloading && ranged) {
      desired = 'reload';
      fade = 0.12;
    } else if (st.air) {
      desired = st.jumpPhase === 'start' ? 'jumpStart' : 'jumpAir';
      fade = 0.1;
    } else if (st.jumpPhase === 'land') {
      desired = 'jumpLand';
      fade = 0.07;
    } else if (st.stumbleT > 0) {
      desired = 'stumble';
      fade = 0.08;
    } else if (st.curbT > 0) {
      desired = 'climbCurb';
      fade = 0.08;
    } else if (st.stopT > 0) {
      desired = 'sprintStop';
      fade = 0.09;
    } else if (st.turnT > 0) {
      desired = 'turnSharp';
      fade = 0.09;
    } else if (st.walkStartT > 0 && speed > 0.3) {
      desired = 'walkStart';
      fade = 0.1;
    } else if (st.crouch) {
      desired = speed > 0.35 ? 'crouchWalk' : 'crouchIdle';
      timeScale = speed > 0.35 ? clamp(speed / 2.2, 0.7, 1.4) : 1;
    } else if (st.gesture && speed < .3 && !st.armsUp && !st.aim) {
      desired = st.gesture;
      fade = .22;
    } else if (st.gait === 'jog' && speed > 3.6) {
      desired = 'jog';
      timeScale = clamp(speed / 4, .85, 1.35);
    } else if (st.gait === 'stroll' && speed > .3) {
      desired = 'stroll';
      timeScale = clamp(speed / 1.38, .57, 1.5);
    } else if (st.sprint && speed > 5.5) {
      desired = 'sprint';
      timeScale = clamp(speed / 8.2, 0.85, 1.35);
    } else if (speed > 3.6) {
      desired = 'run';
      timeScale = clamp(speed / 5.2, 0.8, 1.3);
    } else if (speed > 0.3) {
      desired = 'walk';
      timeScale = clamp(speed / 2.4, 0.65, 1.45);
    }

    // Some clips leave the neck unkeyed. Strip the previous look offset
    // before sampling, otherwise it accumulates on every animation tick.
    this.headBone.quaternion.copy(this.headPose);
    this.neckBone.quaternion.copy(this.neckPose);
    const startingStride = st.stridePhase != null && desired !== this.curState &&
      (desired === 'walk' || desired === 'stroll' || desired === 'jog');
    this._switchState(desired, fade, forceRestart);
    if (startingStride) {
      const action = this.actions[desired];
      action.time = action.getClip().duration * st.stridePhase;
    }
    const curAct = this.actions[this.curState];
    if (curAct) curAct.timeScale = timeScale;
    this.mixer.update(stepDt);
    // Phase offset keeps crowds from blinking together.
    const phase = (this.mixer.time + this.mesh.id * 0.73) % 4.1;
    this.bones[16].scale.y = st.dead ? 0.025 : clamp(Math.abs(phase - 3.8) / 0.085, 0.025, 1);
    this.headPose.copy(this.headBone.quaternion);
    this.neckPose.copy(this.neckBone.quaternion);

    this.weaponMesh.visible = !st.swim && this.weaponKind !== 'none' && this.weaponKind !== 'fist';
    if (st.swim) return;
    if (st.dead) return;

    // 2. Upper-body aim / weapon stance + recoil overlay (runs cleanly over walk/run/crouch!)
    this.aimBlend = damp(this.aimBlend, st.aim ? 1 : 0, 16, stepDt);
    const uL = this.bones[5], fL = this.bones[6];
    const uR = this.bones[7], fR = this.bones[8];
    this.weaponMesh.rotation.set(0, 0, 0);

    if (st.armsUp) {
      uL.rotation.set(-2.75, 0, 0.32);
      fL.rotation.set(-0.25, 0, 0);
      uR.rotation.set(-2.75, 0, -0.32);
      fR.rotation.set(-0.25, 0, 0);
    } else if (ranged && !st.reloading && !st.ride && !st.drive && st.attack < 0) {
      const w = Math.max(this.aimBlend, 0.35);
      const pitchOff = (st.lookPitch || 0) * 0.55 * this.aimBlend;
      const aimX = lerp(-0.55, -1.48, this.aimBlend) + pitchOff - (st.recoil || 0) * 0.28;
      uR.rotation.x = lerp(uR.rotation.x, aimX, w);
      uR.rotation.y = lerp(uR.rotation.y, 0.08 * this.aimBlend, w);
      uR.rotation.z = lerp(uR.rotation.z, -0.04, w);
      fR.rotation.x = lerp(fR.rotation.x, -0.14 - (st.recoil || 0) * 0.16, w);
      if (twoHand) {
        // Bend the firing elbow to seat the stock and bring the support
        // hand across the chest. Counter-rotate the socket to level the barrel.
        const a = this.aimBlend;
        uR.rotation.x = lerp(uR.rotation.x, -0.6 + pitchOff - (st.recoil || 0) * 0.19, a);
        uR.rotation.y *= 1 - a;
        uR.rotation.z = lerp(uR.rotation.z, 0.12, a);
        fR.rotation.x = lerp(fR.rotation.x, -1.57, a);
        fR.rotation.z = lerp(fR.rotation.z, 0.28, a);
        uL.rotation.x = lerp(uL.rotation.x, -1.17 + pitchOff, a);
        uL.rotation.z = lerp(uL.rotation.z, -0.56, a);
        fL.rotation.x = lerp(fL.rotation.x, -0.44, a);
        fL.rotation.z = lerp(fL.rotation.z, -0.24, a);
        this.weaponMesh.rotation.set(0.61 * a, -0.06 * a, -0.3 * a);
      }
    }

    // 3. Head look-at & uneven-ground foot alignment (near LOD only)
    if (lod === 0 && !st.ride && !st.drive) {
      const targetY = clamp(st.lookYaw || 0, -0.78, 0.78);
      const targetP = clamp(st.lookPitch || 0, -0.45, 0.45);
      this.lookYaw = damp(this.lookYaw, targetY, 10, stepDt);
      this.lookPitch = damp(this.lookPitch, targetP, 10, stepDt);
      this.neckBone.rotation.y += this.lookYaw * 0.35;
      this.neckBone.rotation.x += this.lookPitch * 0.35;
      this.headBone.rotation.y += this.lookYaw * 0.65;
      this.headBone.rotation.x += this.lookPitch * 0.65;
      if (st.footSlope) {
        const slope = clamp(st.footSlope, -0.35, 0.35);
        if (this.bones[14]) this.bones[14].rotation.x += slope;
        if (this.bones[15]) this.bones[15].rotation.x += slope;
      }
      if (st.curbStep) {
        const stepH = clamp(st.curbStep, 0, 0.35);
        if (this.bones[9]) this.bones[9].rotation.x -= stepH * 1.4;
        if (this.bones[10]) this.bones[10].rotation.x += stepH * 1.6;
        if (this.bones[14]) this.bones[14].rotation.x -= stepH * 0.4;
      }
      if (st.handleReach) {
        const reach = clamp(st.handleReach, 0, 1);
        if (this.bones[7]) this.bones[7].rotation.x = lerp(this.bones[7].rotation.x, -1.05, reach);
        if (this.bones[8]) this.bones[8].rotation.x = lerp(this.bones[8].rotation.x, -0.42, reach);
      }
      if (st.carry) {
        const carry = clamp(st.carry, 0, 1);
        if (this.bones[5]) this.bones[5].rotation.x = lerp(this.bones[5].rotation.x, -0.82, carry);
        if (this.bones[6]) this.bones[6].rotation.x = lerp(this.bones[6].rotation.x, -0.58, carry);
        if (this.bones[7]) this.bones[7].rotation.x = lerp(this.bones[7].rotation.x, -0.82, carry);
        if (this.bones[8]) this.bones[8].rotation.x = lerp(this.bones[8].rotation.x, -0.58, carry);
      }
    }
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mesh);
    this.skeleton.dispose();
    if (this._geo) { this._geo.dispose(); this._geo = null; }
  }
}
