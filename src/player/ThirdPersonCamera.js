import * as THREE from 'three';
import { clamp, damp, dampAngle, wrapAngle } from '../utils/math.js';
import { settings } from '../core/Settings.js';
import { RAY_CAM } from '../physics/PhysicsWorld.js';

/**
 * Spring-arm third person camera for on-foot, over-the-shoulder aiming,
 * speed-reactive driving, and the main menu flyover.
 */
export class ThirdPersonCamera {
  constructor(game, camera) {
    this.game = game;
    this.camera = camera;
    this.yaw = 0;
    this.pitch = 0.22;
    this.dist = 4.2;
    this.armDist = 4.2; // spring-arm post-collision distance
    this.shoulder = 0;
    this.fov = 62;
    this.baseFov = 62;
    this.shake = 0;
    this.impactKick = 0;
    this.idleT = 0;
    this.menuAngle = 0;
    this.target = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this.snap = true;
  }

  addShake(a) {
    this.shake = Math.min(1.2, this.shake + a);
  }

  addImpact(strength) {
    this.shake = Math.min(1.25, this.shake + strength * 0.9);
    this.impactKick = Math.min(0.9, this.impactKick + strength * 0.55);
  }

  /** Aim ray from camera centre. */
  getAimRay(out = {}) {
    const c = this.camera;
    c.getWorldDirection(this._look);
    out.ox = c.position.x; out.oy = c.position.y; out.oz = c.position.z;
    out.dx = this._look.x; out.dy = this._look.y; out.dz = this._look.z;
    return out;
  }

  update(dt, mode) {
    const g = this.game;
    const inp = g.input;
    const cam = this.camera;
    const sens = 0.0022 * settings.get('sensitivity');
    const inv = settings.get('invertY') ? -1 : 1;
    const baseFov = settings.get('fov');
    this.fov += baseFov - this.baseFov;
    this.baseFov = baseFov;

    if (mode === 'menu') {
      this.menuAngle += dt * 0.06;
      const r = 150;
      cam.position.set(Math.cos(this.menuAngle) * r, 52 + Math.sin(this.menuAngle * 2) * 8, Math.sin(this.menuAngle) * r + 30);
      cam.lookAt(0, 8, 20);
      cam.fov = 58;
      cam.updateProjectionMatrix();
      return;
    }

    let moved = false;
    if (g.canControl && (inp.locked || inp.fallback)) {
      if (inp.dx || inp.dy) moved = true;
      this.yaw -= inp.dx * sens;
      this.pitch += inp.dy * sens * inv;
    }
    if (g.canControl) {
      const k = 1.9 * dt;
      if (inp.isActionDown('lookLeft')) { this.yaw += k; moved = true; }
      if (inp.isActionDown('lookRight')) { this.yaw -= k; moved = true; }
      if (inp.isActionDown('lookUp')) { this.pitch -= k * 0.8; moved = true; }
      if (inp.isActionDown('lookDown')) { this.pitch += k * 0.8; moved = true; }
    }
    this.pitch = clamp(this.pitch, -0.58, 1.22);
    this.yaw = wrapAngle(this.yaw);
    this.idleT = moved ? 0 : this.idleT + dt;

    const p = g.player;
    const v = p.inVehicle;
    let tx, ty, tz, dist, fovT, shoulder = 0, speedVib = 0;

    if (v) {
      const T = v.type;
      const sp = Math.abs(v.speed);
      const speedFrac = clamp(sp / T.maxSpeed, 0, 1);
      const gy = g.layout.groundY(v.x, v.z);
      tx = v.x;
      ty = gy + (v.typeId === 'pickup' ? 1.55 : v.typeId === 'sports' ? 1.12 : 1.3);
      tz = v.z;
      dist = 5.5 + T.size[1] * 0.34 + speedFrac * 2.1 + this.impactKick * 0.65;
      fovT = baseFov + speedFrac * 22 + this.impactKick * 6;
      const surf = g.layout.surfaceAt(v.x, v.z);
      speedVib = (speedFrac * speedFrac * 0.025) + ((surf === 'sand' || surf === 'grass') ? speedFrac * 0.04 : 0);
      if (this.idleT > 1.25) {
        const tgtYaw = v.speed < -3.5 ? v.yaw + Math.PI : v.yaw;
        this.yaw = dampAngle(this.yaw, tgtYaw, sp > 1.5 ? 2.6 : 0.65, dt);
        this.pitch = damp(this.pitch, 0.2, 1.6, dt);
      }
    } else {
      const aim = p.aiming;
      tx = p.x;
      ty = p.y + p.sidewalkY + (p.crouch ? 1.15 : 1.58);
      tz = p.z;
      dist = aim ? 2.45 : p.sprinting ? 4.65 : 4.05;
      shoulder = aim ? 0.68 : 0.16;
      fovT = baseFov + (aim ? -14 : p.sprinting ? 5 : 0);
    }

    this.impactKick = damp(this.impactKick, 0, 7, dt);

    if (this.snap) {
      this.dist = this.armDist = dist;
      this.fov = fovT;
      this.shoulder = shoulder;
      this.target.set(tx, ty, tz);
      this.snap = false;
    }

    this.dist = damp(this.dist, dist, 7.5, dt);
    this.fov = damp(this.fov, fovT, 6.5, dt);
    this.shoulder = damp(this.shoulder, shoulder, 13, dt);
    this.target.x = v ? tx : damp(this.target.x, tx, 22, dt);
    this.target.y = damp(this.target.y, ty, 11, dt);
    this.target.z = v ? tz : damp(this.target.z, tz, 22, dt);

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const fx = Math.sin(this.yaw) * cp, fy = -sp, fz = Math.cos(this.yaw) * cp;
    const rx = -Math.cos(this.yaw), rz = Math.sin(this.yaw);

    // 3-probe spring arm wall collision (center + left/right shoulder probes)
    const bx = this.target.x + rx * this.shoulder, by = this.target.y, bz = this.target.z + rz * this.shoulder;
    let clearD = this.dist;
    for (const off of [0, -0.26, 0.26]) {
      const hit = g.physics.raycast(bx + rx * off, by, bz + rz * off, -fx, -fy, -fz, this.dist + 0.35, RAY_CAM);
      if (hit) clearD = Math.min(clearD, Math.max(0.65, hit.t - 0.32));
    }
    // Instant pull-in when blocked by a wall, smooth spring-out when clearing the corner
    this.armDist = clearD < this.armDist ? damp(this.armDist, clearD, 28, dt) : damp(this.armDist, clearD, 8, dt);

    let cx = bx - fx * this.armDist;
    let cy = by - fy * this.armDist;
    let cz = bz - fz * this.armDist;
    if (cy < 0.4) cy = 0.4;

    // Combined impact shake + high-speed micro-vibration
    const totalShake = this.shake * 0.34 + speedVib;
    if (totalShake > 0.001) {
      cx += (Math.random() - 0.5) * totalShake;
      cy += (Math.random() - 0.5) * totalShake;
      cz += (Math.random() - 0.5) * totalShake;
    }
    if (this.shake > 0.001) this.shake = damp(this.shake, 0, 4.5, dt);

    cam.position.set(cx, cy, cz);
    cam.lookAt(cx + fx, cy + fy, cz + fz);
    if (Math.abs(cam.fov - this.fov) > 0.05) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }
}
