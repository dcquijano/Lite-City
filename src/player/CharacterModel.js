import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder.js';
import { clamp, damp, lerp } from '../utils/math.js';

export const SKIN_TONES = [0xf1c8a5, 0xe0ac86, 0xc68a64, 0x9a6a46, 0x6f4a30];
export const DEFAULT_OUTFIT = {
  skin: 0xe0ac86, hair: 0x2b1d14, shirt: 0xf2f2f2, pants: 0x2f4d80, shoes: 0x1c1c1c, hat: 'none', hatColor: 0xcc2222,
};

const gunCache = new Map();

function gunGeometry(kind) {
  if (gunCache.has(kind)) return gunCache.get(kind);
  const b = new GeoBuilder();
  const dark = 0x1d1f22, metal = 0x3a3d42, wood = 0x7a5232;
  // geometry is authored in the right-hand frame: barrel along local -y, up = +z
  if (kind === 'pistol') {
    b.box(0, -0.74, 0.02, 0.05, 0.26, 0.07, dark);
    b.box(0, -0.6, -0.04, 0.05, 0.07, 0.12, metal);
  } else if (kind === 'smg') {
    b.box(0, -0.78, 0.02, 0.06, 0.42, 0.09, dark);
    b.box(0, -0.62, -0.1, 0.05, 0.08, 0.16, metal);
    b.box(0, -0.86, 0.0, 0.03, 0.12, 0.03, metal);
  } else if (kind === 'shotgun') {
    b.box(0, -0.95, 0.03, 0.05, 0.7, 0.05, metal);
    b.box(0, -0.78, -0.02, 0.07, 0.3, 0.07, wood);
    b.box(0, -0.52, 0.0, 0.07, 0.18, 0.1, wood);
  } else if (kind === 'bat') {
    b.box(0, -0.9, 0.0, 0.07, 0.7, 0.07, 0xc79a5c);
    b.box(0, -0.55, 0.0, 0.045, 0.2, 0.045, 0x8a6a3a);
  }
  const g = b.build();
  gunCache.set(kind, g);
  return g;
}

/**
 * Low-poly articulated humanoid built from 5 vertex-coloured meshes
 * (torso+head, two arms, two legs) so each character costs ~6 draw calls.
 * All animation is procedural.
 */
export class CharacterModel {
  constructor(assets, outfit = {}) {
    this.mat = assets.mat.vertex;
    this.outfit = { ...DEFAULT_OUTFIT, ...outfit };
    this.group = new THREE.Group();
    this.body = new THREE.Group(); // torso+head+arms (moved for crouch)
    this.group.add(this.body);
    this.torso = new THREE.Mesh(undefined, this.mat);
    this.body.add(this.torso);
    this.armL = new THREE.Group();
    this.armR = new THREE.Group();
    this.armL.position.set(0.31, 1.45, 0);
    this.armR.position.set(-0.31, 1.45, 0);
    this.armMeshL = new THREE.Mesh(undefined, this.mat);
    this.armMeshR = new THREE.Mesh(undefined, this.mat);
    this.armL.add(this.armMeshL);
    this.armR.add(this.armMeshR);
    this.body.add(this.armL, this.armR);
    this.legL = new THREE.Group();
    this.legR = new THREE.Group();
    this.legL.position.set(0.11, 0.9, 0);
    this.legR.position.set(-0.11, 0.9, 0);
    this.legMeshL = new THREE.Mesh(undefined, this.mat);
    this.legMeshR = new THREE.Mesh(undefined, this.mat);
    this.legL.add(this.legMeshL);
    this.legR.add(this.legMeshR);
    this.group.add(this.legL, this.legR);
    this.weaponMesh = new THREE.Mesh(undefined, this.mat);
    this.weaponMesh.visible = false;
    this.armR.add(this.weaponMesh);
    this.weaponKind = 'none';
    this.phase = Math.random() * 6;
    this.t = 0;
    this.deadT = 0;
    this.aimBlend = 0;
    this.crouchBlend = 0;
    this._geos = [];
    this.setOutfit(this.outfit);
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = true; } });
  }

  setOutfit(outfit) {
    this.outfit = { ...this.outfit, ...outfit };
    const o = this.outfit;
    for (const g of this._geos) g.dispose();
    this._geos = [];
    // torso + head
    const t = new GeoBuilder();
    t.box(0, 0.9, 0, 0.46, 0.62, 0.26, o.shirt, { bottom: true });
    t.box(0, 0.88, 0, 0.47, 0.06, 0.27, o.pants); // belt line
    t.box(0, 1.52, 0, 0.12, 0.08, 0.12, o.skin); // neck
    t.box(0, 1.6, 0, 0.24, 0.26, 0.24, o.skin, { bottom: true });
    t.box(0, 1.76, -0.01, 0.255, 0.07, 0.26, o.hair);
    t.box(0, 1.62, -0.125, 0.255, 0.22, 0.04, o.hair); // back hair
    t.box(0.06, 1.68, 0.122, 0.04, 0.035, 0.01, 0x111111); // eyes
    t.box(-0.06, 1.68, 0.122, 0.04, 0.035, 0.01, 0x111111);
    if (o.hat === 'cap') {
      t.box(0, 1.8, 0, 0.27, 0.1, 0.28, o.hatColor);
      t.box(0, 1.8, 0.2, 0.25, 0.03, 0.14, o.hatColor);
    } else if (o.hat === 'beanie') {
      t.box(0, 1.77, 0, 0.27, 0.15, 0.28, o.hatColor);
      t.box(0, 1.92, 0, 0.1, 0.05, 0.1, o.hatColor);
    } else if (o.hat === 'helmet') {
      t.box(0, 1.76, 0, 0.29, 0.16, 0.3, o.hatColor);
    }
    const arm = new GeoBuilder();
    arm.box(0, -0.34, 0, 0.13, 0.36, 0.13, o.shirt, { bottom: true });
    arm.box(0, -0.6, 0, 0.115, 0.26, 0.115, o.skin, { bottom: true });
    arm.box(0, -0.05, 0, 0.14, 0.1, 0.14, o.shirt);
    const leg = new GeoBuilder();
    leg.box(0, -0.78, 0, 0.19, 0.78, 0.2, o.pants, { bottom: true });
    leg.box(0, -0.9, 0.04, 0.2, 0.14, 0.3, o.shoes, { bottom: true });
    const gT = t.build(), gA = arm.build(), gL = leg.build();
    this._geos.push(gT, gA, gL);
    this.torso.geometry = gT;
    this.armMeshL.geometry = gA;
    this.armMeshR.geometry = gA;
    this.legMeshL.geometry = gL;
    this.legMeshR.geometry = gL;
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

  /**
   * st: {speed, air, crouch, aim, attack(-1..1 progress), attackKind('punch'|'swing'),
   *      dead, ride, sprint}
   */
  update(dt, st) {
    this.t += dt;
    const speed = st.speed || 0;
    const ranged = this.weaponKind === 'pistol' || this.weaponKind === 'smg' || this.weaponKind === 'shotgun';
    const twoHand = this.weaponKind === 'smg' || this.weaponKind === 'shotgun';

    if (st.dead) {
      this.deadT = Math.min(1, this.deadT + dt * 2.2);
      this.group.rotation.x = lerp(0, -Math.PI / 2 + 0.15, this.deadT);
      this.group.position.y = lerp(0, 0.18, this.deadT);
      this.armL.rotation.x = this.armR.rotation.x = -0.4;
      this.legL.rotation.x = this.legR.rotation.x = 0.1;
      return;
    }
    if (this.deadT > 0) {
      this.deadT = 0;
      this.group.rotation.x = 0;
      this.group.position.y = 0;
    }

    this.crouchBlend = damp(this.crouchBlend, st.crouch ? 1 : 0, 14, dt);
    this.aimBlend = damp(this.aimBlend, st.aim ? 1 : 0, 16, dt);
    const cb = this.crouchBlend;
    this.body.position.y = -0.42 * cb;
    this.legL.position.y = this.legR.position.y = 0.9 - 0.42 * cb;
    this.legMeshL.scale.y = this.legMeshR.scale.y = 1 - 0.0 * cb;

    if (st.ride) {
      this.legL.rotation.x = this.legR.rotation.x = -1.25;
      this.legL.rotation.z = -0.25;
      this.legR.rotation.z = 0.25;
      this.armL.rotation.x = this.armR.rotation.x = -1.2;
      this.body.rotation.x = 0.35;
      return;
    }
    this.legL.rotation.z = this.legR.rotation.z = 0;
    this.phase += dt * speed * (cb > 0.5 ? 5 : 4.2);
    const amp = clamp(speed / 5.5, 0, 1) * 0.95;
    const s = Math.sin(this.phase);
    this.body.rotation.x = damp(this.body.rotation.x, st.sprint ? 0.28 : 0.02 + cb * 0.15, 10, dt);
    this.body.position.y += Math.abs(Math.cos(this.phase)) * 0.03 * clamp(speed / 5, 0, 1);

    if (st.air) {
      this.legL.rotation.x = -0.7;
      this.legR.rotation.x = 0.35;
      this.armL.rotation.x = -2.3;
      this.armR.rotation.x = -2.3;
    } else {
      this.legL.rotation.x = s * amp;
      this.legR.rotation.x = -s * amp;
      const breathe = Math.sin(this.t * 2) * 0.03;
      this.armL.rotation.x = -s * amp * 0.9 + breathe;
      this.armR.rotation.x = s * amp * 0.9 - breathe;
    }
    this.armL.rotation.z = 0.05;
    this.armR.rotation.z = -0.05;

    // weapons / aiming stance
    if (ranged) {
      const ready = st.aim ? 1 : 0.0;
      const base = -0.55; // lowered "ready"
      const up = -Math.PI / 2 + 0.03;
      this.armR.rotation.x = lerp(st.air ? this.armR.rotation.x : base, up, Math.max(this.aimBlend, ready));
      if (twoHand) this.armL.rotation.x = lerp(this.armL.rotation.x, up + 0.25, this.aimBlend);
      this.armR.rotation.z = lerp(this.armR.rotation.z, 0, this.aimBlend);
      if (st.recoil > 0) this.armR.rotation.x -= st.recoil * 0.25;
    }

    // melee
    if (st.attack >= 0) {
      const p = clamp(st.attack, 0, 1);
      const k = Math.sin(p * Math.PI);
      if (st.attackKind === 'swing') {
        this.armR.rotation.x = lerp(-2.4, 0.5, p);
        this.body.rotation.y = lerp(0.5, -0.6, p);
      } else {
        this.armR.rotation.x = -Math.PI / 2 * k - 0.1;
        this.body.rotation.y = -0.35 * k;
      }
    } else {
      this.body.rotation.y = damp(this.body.rotation.y, 0, 14, dt);
    }
  }

  dispose() {
    for (const g of this._geos) g.dispose();
    this._geos = [];
  }
}
