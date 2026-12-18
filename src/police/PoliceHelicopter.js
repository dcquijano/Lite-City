import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder.js';
import { DISPATCH } from './Dispatch.js';
import { angleDiff, clamp, damp } from '../utils/math.js';

const DOWN = new THREE.Vector3(0, -1, 0);
const _dir = new THREE.Vector3();
const _mount = new THREE.Vector3();

export const HELI_SIGHT = 125; // metres of horizontal reach for spotting the player
const SPECS = {
  police: { body: 0x18202e, stripe: 0xdfe6ee, speed: 34, radius: 42, altitude: 40, fires: false, light: 0xffedc4 },
  army: { body: 0x4a5738, stripe: 0x2e3622, speed: 44, radius: 52, altitude: 46, fires: true, light: 0xcfe0ff },
};

function build(spec) {
  const b = new GeoBuilder();
  const glass = 0x0d1a2b, dark = 0x14171c;
  b.box(0, 0.35, 0.3, 1.9, 1.55, 3.6, spec.body);
  b.taper(0, 0.4, 2.55, 1.9, 1.5, 1.1, 0.6, 1.2, spec.body, 0.25);
  b.taper(0, 1.0, 2.2, 1.7, 1.0, 1.2, 0.3, 0.8, glass, 0.25);
  b.box(0, 0.8, 0.3, 1.94, 0.2, 3.0, spec.stripe);
  b.box(0, 1.85, -0.4, 1.3, 0.55, 1.8, spec.body);
  b.box(0, 1.0, -3.3, 0.5, 0.55, 4.4, spec.body);
  b.box(0, 1.0, -5.35, 0.14, 1.5, 0.9, spec.stripe);
  b.box(0, 1.25, -5.0, 1.5, 0.1, 0.6, spec.body);
  for (const s of [-1, 1]) {
    b.box(s * 0.95, 0, 0.4, 0.1, 0.1, 3.6, dark);
    b.box(s * 0.95, 0.1, 1.3, 0.08, 0.4, 0.08, dark);
    b.box(s * 0.95, 0.1, -0.5, 0.08, 0.4, 0.08, dark);
  }
  return b;
}

function rotor(span, thickness, axis) {
  const b = new GeoBuilder();
  if (axis === 'y') {
    b.box(0, 0, 0, span, 0.05, 0.38, 0x14171c);
    b.box(0, 0, 0, 0.38, 0.05, span, 0x14171c);
  } else {
    b.box(0, 0, 0, thickness, span, 0.2, 0x14171c);
    b.box(0, 0, 0, thickness, 0.2, span, 0x14171c);
  }
  return b;
}

/** Pursuit helicopter: finds the player from above, shadows the last known position and, in army colors, fires. */
export class PoliceHelicopter {
  constructor(game, police) {
    this.game = game;
    this.police = police;
    this.active = false;
    this.kind = 'police';
    this.phase = 'arrive';
    this.respawnT = 0;
    this.angle = 0;
    this.fireT = 0;
    this.seeT = -9;
    this.seeV = false;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.group = null;
    this.parts = null;
  }

  get blip() {
    return this.active ? { x: this.pos.x, z: this.pos.z, label: 'Helicopter', icon: '✈' } : null;
  }

  ensureMesh() {
    if (this.group && this.group.userData.kind === this.kind) return;
    this.disposeMesh();
    const g = this.game, spec = SPECS[this.kind];
    const group = new THREE.Group();
    group.rotation.order = 'YXZ';
    group.userData.kind = this.kind;
    group.add(new THREE.Mesh(build(spec).build(), g.assets.mat.vertex));
    const main = new THREE.Mesh(rotor(10, 0, 'y').build(), g.assets.mat.vertex);
    main.position.set(0, 2.5, -0.4);
    const tail = new THREE.Mesh(rotor(1.5, 0.05, 'x').build(), g.assets.mat.vertex);
    tail.position.set(0.24, 1.3, -5.4);
    const beacon = new THREE.Mesh(new GeoBuilder().box(0, 0, 0, 0.18, 0.12, 0.18, 0xffffff).build(),
      new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false, fog: false }));
    beacon.position.set(0, 2.2, -5.2);
    group.add(main, tail, beacon);
    group.visible = false;
    g.scene.add(group);
    this.group = group;
    this.parts = { main, tail, beacon, beam: null, pool: null };

    const { geo, mat, tex } = g.assets;
    if (geo?.plane && tex?.glow) {
      const glow = new THREE.MeshBasicMaterial({
        map: tex.glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
      });
      const pool = new THREE.Mesh(geo.plane, glow.clone());
      pool.material.color.setHex(spec.light);
      pool.renderOrder = 2;
      const cone = new THREE.CylinderGeometry(0.025, 1, 1, 24, 1, true);
      cone.translate(0, -0.5, 0);
      const shaft = g.renderer && mat?.lampCone ? mat.lampCone.clone() : glow.clone();
      if (shaft.isShaderMaterial) shaft.uniforms.uColor.value.setHex(spec.light);
      else if (tex.lightCone) { shaft.map = tex.lightCone; shaft.color.setHex(spec.light); }
      const beam = new THREE.Mesh(cone, shaft);
      beam.renderOrder = 3;
      pool.visible = beam.visible = false;
      pool.frustumCulled = beam.frustumCulled = false;
      g.scene.add(pool, beam);
      this.parts.pool = pool;
      this.parts.beam = beam;
    }
  }

  disposeMesh() {
    const g = this.game;
    if (this.group) {
      g.scene.remove(this.group);
      this.group.traverse(o => { o.geometry?.dispose(); if (o.material && o.material !== g.assets.mat.vertex) o.material.dispose(); });
    }
    for (const k of ['beam', 'pool']) {
      const m = this.parts?.[k];
      if (!m) continue;
      g.scene.remove(m);
      if (k === 'beam') m.geometry.dispose();
      m.material.dispose();
    }
    this.group = this.parts = null;
  }

  deploy(kind) {
    const g = this.game, p = g.player;
    this.kind = kind;
    this.ensureMesh();
    const a = Math.random() * Math.PI * 2;
    this.pos.set(p.x + Math.cos(a) * 300, SPECS[kind].altitude + 22, p.z + Math.sin(a) * 300);
    this.vel.set(0, 0, 0);
    this.yaw = Math.atan2(p.x - this.pos.x, p.z - this.pos.z);
    this.angle = a;
    this.phase = 'arrive';
    this.active = true;
    this.fireT = 1.5;
    this.seeV = false;
    this.group.visible = true;
    g.hud?.toast(kind === 'army' ? 'Military helicopter inbound' : 'Police helicopter inbound', 'warn', 2200);
  }

  dismiss() {
    if (this.active) this.phase = 'leave';
  }

  /** True while the crew has the player in their searchlight. */
  sees(p) {
    if (!this.active || this.phase === 'leave') return false;
    const g = this.game;
    if (g.time - this.seeT < 0.3) return this.seeV;
    this.seeT = g.time;
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    let v = false;
    if (dx * dx + dz * dz < HELI_SIGHT * HELI_SIGHT && !(p.diveDepth > 0.8)) {
      v = g.physics.lineOfSight(this.pos.x, this.pos.y - 1, this.pos.z, p.x, 1.4, p.z);
    }
    this.seeV = v;
    return v;
  }

  update(dt) {
    const g = this.game, pol = this.police;
    const want = DISPATCH[pol.wanted].heli;
    if (!this.active) {
      this.respawnT -= dt;
      if (want && this.respawnT <= 0 && g.player.alive && g.state === 'playing') this.deploy(want);
      return;
    }
    if (!want || want !== this.kind) this.phase = 'leave';
    const spec = SPECS[this.kind], p = g.player;

    // Hold over the player when seen, otherwise over the last place they were spotted.
    const seen = pol.seenNow;
    const tx = seen ? p.x : pol.lastKnown.x, tz = seen ? p.z : pol.lastKnown.z;
    let goalX, goalZ, goalY = spec.altitude + Math.sin(g.time * 0.7) * 1.4, speed = spec.speed;
    if (this.phase === 'leave') {
      _dir.set(this.pos.x - p.x, 0, this.pos.z - p.z);
      if (_dir.lengthSq() < 1) _dir.set(1, 0, 0);
      _dir.normalize();
      goalX = this.pos.x + _dir.x * 200; goalZ = this.pos.z + _dir.z * 200; goalY += 24;
    } else {
      this.angle += (spec.speed * 0.42 / spec.radius) * dt;
      goalX = tx + Math.cos(this.angle) * spec.radius;
      goalZ = tz + Math.sin(this.angle) * spec.radius;
      if (this.phase === 'arrive' && Math.hypot(goalX - this.pos.x, goalZ - this.pos.z) < 55) this.phase = 'hunt';
    }
    const gx = goalX - this.pos.x, gz = goalZ - this.pos.z, gd = Math.hypot(gx, gz) || 1;
    const sp = this.phase === 'hunt' ? Math.min(speed, 6 + gd * 1.3) : speed;
    this.vel.x = damp(this.vel.x, (gx / gd) * sp, 1.6, dt);
    this.vel.z = damp(this.vel.z, (gz / gd) * sp, 1.6, dt);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.pos.y = damp(this.pos.y, goalY, 0.9, dt);

    // Face the target while circling, and the way it is flying when leaving.
    const face = this.phase === 'leave' ? Math.atan2(this.vel.x, this.vel.z) : Math.atan2(tx - this.pos.x, tz - this.pos.z);
    this.yaw += clamp(angleDiff(this.yaw, face), -1, 1) * Math.min(1, dt * 2.2);

    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const forwardV = this.vel.x * fx + this.vel.z * fz, sideV = this.vel.x * fz - this.vel.z * fx;
    this.group.position.copy(this.pos);
    this.group.rotation.set(clamp(forwardV / 160, -0.12, 0.2), this.yaw, clamp(sideV / 110, -0.3, 0.3));
    this.parts.main.rotation.y += dt * 34;
    this.parts.tail.rotation.x += dt * 48;
    this.parts.beacon.visible = (g.time * 1.6) % 1 < 0.2;

    const sx = seen ? tx : tx + Math.sin(g.time * 0.9) * 18;
    const sz = seen ? tz : tz + Math.cos(g.time * 0.65) * 18;
    this.searchlight(sx, sz);
    if (spec.fires && this.phase === 'hunt') this.shoot(dt, spec);

    const camDist = this.pos.distanceTo(g.camera.position);
    g.audio.updateRotor?.(camDist, this.group.position, dt, this.phase === 'leave' ? 0 : 1);
    this.group.visible = camDist < 520;

    if (this.phase === 'leave' && Math.hypot(this.pos.x - p.x, this.pos.z - p.z) > 330) this.stop(7);
  }

  searchlight(tx, tz) {
    const { beam, pool } = this.parts;
    if (!beam) return;
    const g = this.game, night = g.env?.nightF ?? 0;
    const on = night > 0.02 && this.phase !== 'leave';
    beam.visible = pool.visible = on;
    if (!on) return;
    _mount.set(0, 0.3, 2.2).applyMatrix4(this.group.matrixWorld.compose(
      this.pos, this.group.quaternion, this.group.scale));
    const ty = 0.12;
    _dir.set(tx - _mount.x, ty - _mount.y, tz - _mount.z);
    const length = _dir.length();
    _dir.divideScalar(length || 1);
    const radius = Math.max(3, length * 0.12);
    beam.position.copy(_mount);
    beam.quaternion.setFromUnitVectors(DOWN, _dir);
    beam.scale.set(radius, length, radius);
    if (beam.material.isShaderMaterial) {
      beam.material.uniforms.uMaxDist.value = g.scene.fog?.far ?? 500;
      beam.material.uniforms.uOpacity.value = 0.42 * night;
    } else beam.material.opacity = 0.5 * night;
    pool.position.set(tx, ty, tz);
    pool.scale.set(radius * 2.4, 1, radius * 2.4);
    pool.material.opacity = 0.5 * night;
  }

  shoot(dt, spec) {
    const g = this.game, p = g.player;
    this.fireT -= dt;
    if (this.fireT > 0 || !this.seeV || !p.alive) return;
    this.fireT = 0.45 + Math.random() * 0.3;
    const moving = p.inVehicle ? Math.abs(p.inVehicle.speed) > 8 : p.speedNow > 3;
    const hit = Math.random() < 0.3 * (moving ? 0.5 : 1);
    const jitter = hit ? 0 : (Math.random() - 0.5) * 5;
    const mx = this.pos.x + Math.sin(this.yaw) * 2, mz = this.pos.z + Math.cos(this.yaw) * 2;
    g.combat.addTracer(mx, this.pos.y - 0.4, mz, p.x + jitter, 1.1, p.z + jitter);
    g.audio.gunshot('rifle', g.camera.position.distanceTo(this.pos), this.group.position);
    if (!hit || g.cheats?.god) return;
    const car = p.inVehicle;
    if (car?.typeId === 'tank' || car?.typeId === 'swat') car.damage(4, 'cop');
    else p.takeDamage(6, 'cop', this.pos.x, this.pos.z);
  }

  stop(delay = 0) {
    this.active = false;
    this.respawnT = delay;
    this.seeV = false;
    if (this.group) this.group.visible = false;
    if (this.parts?.beam) this.parts.beam.visible = this.parts.pool.visible = false;
    this.game.audio.updateRotor?.(-1);
  }

  reset() {
    this.stop(0);
    this.disposeMesh();
  }
}
