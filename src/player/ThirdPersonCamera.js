import * as THREE from 'three';
import { clamp, damp, dampAngle, wrapAngle } from '../utils/math.js';
import { settings } from '../core/Settings.js';
import { RAY_CAM } from '../physics/PhysicsWorld.js';

/** Orbit-style third person camera for on-foot, driving and the menu flyover. */
export class ThirdPersonCamera {
  constructor(game, camera) {
    this.game = game;
    this.camera = camera;
    this.yaw = 0;
    this.pitch = 0.22;
    this.dist = 4.2;
    this.shoulder = 0;
    this.fov = 62;
    this.shake = 0;
    this.idleT = 0;
    this.menuAngle = 0;
    this.target = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this.snap = true;
  }

  addShake(a) {
    this.shake = Math.min(1.2, this.shake + a);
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
      if (inp.isDown('ArrowLeft')) { this.yaw += k; moved = true; }
      if (inp.isDown('ArrowRight')) { this.yaw -= k; moved = true; }
      if (inp.isDown('ArrowUp')) { this.pitch -= k * 0.8; moved = true; }
      if (inp.isDown('ArrowDown')) { this.pitch += k * 0.8; moved = true; }
    }
    this.pitch = clamp(this.pitch, -0.6, 1.25);
    this.yaw = wrapAngle(this.yaw);
    this.idleT = moved ? 0 : this.idleT + dt;

    const p = g.player;
    const v = p.inVehicle;
    let tx, ty, tz, dist, fovT, shoulder = 0;
    if (v) {
      const T = v.type;
      tx = v.x; ty = 1.25; tz = v.z;
      dist = 5.6 + T.size[1] * 0.35 + Math.min(2.5, Math.abs(v.speed) * 0.06);
      fovT = 62 + clamp(Math.abs(v.speed) * 0.45, 0, 26);
      if (this.idleT > 1.3) {
        const sp = Math.abs(v.speed);
        const tgtYaw = v.speed < -4 ? v.yaw + Math.PI : v.yaw;
        this.yaw = dampAngle(this.yaw, tgtYaw, sp > 1.5 ? 2.4 : 0.6, dt);
        this.pitch = damp(this.pitch, 0.2, 1.5, dt);
      }
    } else {
      const aim = p.aiming;
      tx = p.x; ty = p.y + (p.crouch ? 1.2 : 1.6); tz = p.z;
      dist = aim ? 2.7 : p.sprinting ? 4.7 : 4.2;
      shoulder = aim ? 0.75 : 0.0;
      fovT = aim ? 50 : p.sprinting ? 68 : 62;
    }
    if (this.snap) {
      this.dist = dist; this.fov = fovT; this.target.set(tx, ty, tz);
      this.snap = false;
    }
    this.dist = damp(this.dist, dist, 7, dt);
    this.fov = damp(this.fov, fovT, 6, dt);
    this.shoulder = damp(this.shoulder, shoulder, 12, dt);
    const posLambda = v ? 14 : 22;
    this.target.x = damp(this.target.x, tx, posLambda, dt);
    this.target.y = damp(this.target.y, ty, 10, dt);
    this.target.z = damp(this.target.z, tz, posLambda, dt);
    if (v) { this.target.x = tx; this.target.z = tz; }

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const fx = Math.sin(this.yaw) * cp, fy = -sp, fz = Math.cos(this.yaw) * cp;
    const rx = -Math.cos(this.yaw), rz = Math.sin(this.yaw);
    let d = this.dist;
    // camera collision (static geometry only)
    const bx = this.target.x + rx * this.shoulder, by = this.target.y, bz = this.target.z + rz * this.shoulder;
    const hit = g.physics.raycast(bx, by, bz, -fx, -fy, -fz, d + 0.3, RAY_CAM);
    if (hit) d = Math.max(0.6, hit.t - 0.3);
    let cx = bx - fx * d, cy = by - fy * d, cz = bz - fz * d;
    if (cy < 0.35) cy = 0.35;
    if (this.shake > 0.001) {
      const s = this.shake * 0.35;
      cx += (Math.random() - 0.5) * s; cy += (Math.random() - 0.5) * s; cz += (Math.random() - 0.5) * s;
      this.shake = damp(this.shake, 0, 4, dt);
    }
    cam.position.set(cx, cy, cz);
    cam.lookAt(cx + fx, cy + fy, cz + fz);
    if (Math.abs(cam.fov - this.fov) > 0.05) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }
}
