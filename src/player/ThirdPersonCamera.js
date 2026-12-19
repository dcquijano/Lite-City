import * as THREE from 'three';
import { clamp, damp, dampAngle, wrapAngle } from '../utils/math.js';
import { settings } from '../core/Settings.js';
import { RAY_CAM } from '../physics/PhysicsWorld.js';

/**
 * Spring-arm third person camera for on-foot, over-the-shoulder aiming,
 * speed-reactive driving.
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
    this.reverseView = false;
    this.cornerLean = 0;
    this.lookAhead = 0;
    this.mode = 'third'; // 'third' | 'cockpit'
    this.cabinYaw = 0;
    this.cabinPitch = 0;
    this.target = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._eyePos = new THREE.Vector3();
    this.snap = true;
  }

  toggleView() {
    const v = this.game.player?.inVehicle;
    if (!v || v.typeId === 'motorcycle') {
      this.mode = 'third';
      return this.mode;
    }
    this.mode = this.mode === 'cockpit' ? 'third' : 'cockpit';
    this.cabinYaw = 0;
    this.cabinPitch = 0;
    this.snap = true;
    this.game.hud?.toast(this.mode === 'cockpit' ? 'Cockpit view' : 'Chase camera', 'info', 1300);
    return this.mode;
  }

  setMode(mode) {
    this.mode = mode === 'cockpit' ? 'cockpit' : 'third';
    this.cabinYaw = 0;
    this.cabinPitch = 0;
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

  update(dt) {
    const g = this.game;
    const inp = g.input;
    const cam = this.camera;
    const sens = 0.0022 * settings.get('sensitivity');
    const inv = settings.get('invertY') ? -1 : 1;
    const baseFov = settings.get('fov');
    this.fov += baseFov - this.baseFov;
    this.baseFov = baseFov;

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
    const reduced = !!settings.get('reducedMotion');
    if (!v || v.typeId === 'motorcycle') {
      if (this.mode === 'cockpit') this.mode = 'third';
      g.vehicles?.cockpit?.setVisible(false);
    }

    // First-person interior cockpit camera
    if (v && this.mode === 'cockpit' && v.typeId !== 'motorcycle') {
      const cockpit = g.vehicles?.cockpit;
      if (cockpit) {
        cockpit.attach(v);
        cockpit.setVisible(true);
        // Hide player body in first-person so shoulders/head never clip the windshield
        p.model.group.visible = false;
        if (moved) {
          this.cabinYaw = clamp(this.cabinYaw - inp.dx * sens * 0.9, -1.15, 1.15);
          this.cabinPitch = clamp(this.cabinPitch + inp.dy * sens * inv * 0.7, -0.35, 0.42);
        } else if (this.idleT > 1.0) {
          this.cabinYaw = damp(this.cabinYaw, 0, 5, dt);
          this.cabinPitch = damp(this.cabinPitch, 0.04, 4, dt);
        }
        const eye = cockpit.getEyePosition(this._eyePos);
        const speedFrac = clamp(Math.abs(v.speed) / v.type.maxSpeed, 0, 1);
        const vib = reduced ? 0 : (this.shake * 0.14 + speedFrac ** 2 * 0.005);
        cam.position.set(
          eye.x + (vib ? (Math.random() - 0.5) * vib : 0),
          eye.y + (vib ? (Math.random() - 0.5) * vib : 0),
          eye.z + (vib ? (Math.random() - 0.5) * vib : 0),
        );
        const lookYaw = v.yaw + this.cabinYaw;
        const lookPitch = this.cabinPitch + (v.pitchVis || 0) * (reduced ? 0.15 : 0.45);
        const cp = Math.cos(lookPitch), sp = Math.sin(lookPitch);
        cam.lookAt(
          cam.position.x + Math.sin(lookYaw) * cp * 20,
          cam.position.y - sp * 20,
          cam.position.z + Math.cos(lookYaw) * cp * 20,
        );
        if (!reduced) cam.rotateZ((v.lean || 0) * 0.35);
        this.yaw = lookYaw;
        this.pitch = lookPitch;
        if (this.shake > 0.001) this.shake = damp(this.shake, 0, 5.5, dt);
        const fovT = baseFov + (reduced ? 0 : speedFrac * 6);
        this.fov = damp(this.fov, fovT, 8, dt);
        if (Math.abs(cam.fov - this.fov) > 0.05) {
          cam.fov = this.fov;
          cam.updateProjectionMatrix();
        }
        this.snap = false;
        return;
      }
    } else {
      g.vehicles?.cockpit?.setVisible(false);
      if (v && p.alive && p.model?.group) p.model.group.visible = true;
    }

    let tx, ty, tz, dist, fovT, shoulder = 0, speedVib = 0;
    let roll = 0;

    if (v) {
      const T = v.type;
      const sp = Math.abs(v.speed);
      const speedFrac = clamp(sp / T.maxSpeed, 0, 1);
      const gy = g.layout.groundY(v.x, v.z);
      tx = v.x;
      ty = gy + (T.cameraHeight ?? (v.typeId === 'bus' ? 2.7 : v.typeId === 'summit' ? 1.64 : v.typeId === 'pickup' ? 1.55 : v.typeId === 'sports' ? 1.12 : 1.3));
      tz = v.z;
      const freeLook = !!v.turret || this.idleT < 1.1;
      if (v.speed < -3.5) this.reverseView = true;
      else if (v.speed > 1.0 || this.snap) this.reverseView = false;
      const heading = v.yaw + (this.reverseView ? Math.PI : 0);
      // Preview the corner using the actual direction of travel during slip.
      const slip = Math.atan2(v.latSpeed * (this.reverseView ? -1 : 1), Math.max(5, sp));
      const lead = clamp(v.yawRate * 0.14 - slip * 0.35, -0.32, 0.32);
      this.lookAhead = damp(this.snap ? 0 : this.lookAhead, freeLook ? 0 : speedFrac * 1.75, 5, dt);
      tx += Math.sin(heading) * this.lookAhead;
      tz += Math.cos(heading) * this.lookAhead;
      dist = (v.typeId === 'bus' ? 7.1 : T.cameraHeight ? 6 : 4.5) + T.size[1] * 0.35 + this.lookAhead + speedFrac * 1.1 + this.impactKick * 0.65;
      fovT = baseFov - 4 + speedFrac * 15 + this.impactKick * 5;
      const surf = g.layout.surfaceAt(v.x, v.z);
      speedVib = speedFrac ** 2 * 0.012 + ((surf === 'sand' || surf === 'grass') ? speedFrac * 0.036 : 0);
      if (this.snap) {
        this.yaw = heading;
        this.pitch = v.turret ? 0.055 : 0.155;
      } else if (!freeLook) {
        this.yaw = dampAngle(this.yaw, heading + lead, sp > 1.5 ? 3.8 + speedFrac * 1.6 : 0.8, dt);
        this.pitch = damp(this.pitch, 0.15 + speedFrac * 0.035, 2.5, dt);
      }
      if (!freeLook) roll = clamp(v.yawRate * v.speed * 0.0017, -0.032, 0.032);
    } else {
      const aim = p.aiming;
      const ranged = g.combat?.currentWeapon?.type === 'ranged' && !p.swimming;
      tx = p.x;
      ty = p.y + p.sidewalkY + (p.crouch ? 1.15 : 1.58);
      if (p.diveDepth > .55) {
        ty = p.y + 1.06;
      } else if (p.waterDepth) {
        // Keep the spring arm above the waves while looking toward shore.
        ty = Math.max(ty, .66);
        this.pitch = Math.max(this.pitch, -.04);
      }
      tz = p.z;
      dist = aim ? 2.45 : p.sprinting ? 4.65 : ranged ? 3.55 : 4.05;
      shoulder = aim ? 0.68 : ranged ? 0.52 : 0.18;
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

    // Keep the right-shoulder offset out of adjacent walls, then cast the 3-probe spring arm.
    let effShoulder = this.shoulder;
    if (effShoulder > 0.05) {
      const shHit = g.physics.raycast(this.target.x, this.target.y, this.target.z, rx, 0, rz, effShoulder + 0.32, RAY_CAM);
      if (shHit) effShoulder = Math.max(0, shHit.t - 0.32);
    }
    const bx = this.target.x + rx * effShoulder, by = this.target.y, bz = this.target.z + rz * effShoulder;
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
    if (p.diveDepth > .55) {
      cy = Math.max(-g.layout.waterDepthAt(cx,cz)+.25, Math.min(-.18,cy));
    } else if (cy < 0.4) cy = 0.4;

    // Combined impact shake + high-speed micro-vibration (reduced when Reduced Motion is enabled)
    const motionScale = reduced ? 0.2 : 1;
    const totalShake = (this.shake * 0.34 + speedVib) * motionScale;
    if (totalShake > 0.001) {
      cx += (Math.random() - 0.5) * totalShake;
      cy += (Math.random() - 0.5) * totalShake;
      cz += (Math.random() - 0.5) * totalShake;
    }
    if (this.shake > 0.001) this.shake = damp(this.shake, 0, 4.5, dt);

    cam.position.set(cx, cy, cz);
    if (p.diveDepth > .55) cam.lookAt(bx, by, bz);
    else cam.lookAt(cx + fx, cy + fy, cz + fz);
    this.cornerLean = damp(this.cornerLean, roll * motionScale, 5, dt);
    if (v) cam.rotateZ(this.cornerLean);
    if (Math.abs(cam.fov - this.fov) > 0.05) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }
}
