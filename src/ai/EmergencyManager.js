import * as THREE from 'three';
import { Pedestrian } from './Pedestrian.js';
import { PARAMEDIC_OUTFIT } from '../player/CharacterModel.js';
import { clamp, dist2 } from '../utils/math.js';
import { responseGap, responseRoute } from './ResponseRoute.js';

export const CALL_FEE = 90;
export const CARE_HP = 35;
const CARE_SECONDS = 3.8;
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);

/** One local EMS crew. Only reserve the patient once a response is possible. */
export class EmergencyManager {
  constructor(game) {
    this.game = game;
    this.phase = 'idle';
    this.cooldown = 0;
    this.van = this.medic = this.medic2 = this.patient = null;
  }

  get blip() {
    if (!this.van || this.phase === 'depart') return null;
    const { x,z } = this.van;
    return { x,z, label:'Ambulance', icon:'✚', color:'#7ff6db', pulse:this.phase === 'approach' };
  }

  get callProblem() {
    const { player, economy, police } = this.game;
    if (this.phase !== 'idle' || this.cooldown > 0) return 'Crew busy';
    if (!player.alive || player.health >= 100) return 'Full health';
    if (player.inVehicle) return 'Exit your vehicle';
    if (player.swimming || player.diveDepth > 0) return 'Return to shore';
    if (police.wanted) return 'Lose your wanted level';
    if (!this.game.mission?.freeCare && !economy.canAfford(CALL_FEE)) return 'Not enough cash';
    return '';
  }

  call() {
    const g = this.game;
    const problem = this.callProblem;
    if (problem) return g.hud.toast(problem, 'warn', 1800);
    if (!this.dispatch(g.player)) {
      g.hud.toast('Move closer to a clear city street and call again', 'warn', 2600);
      return;
    }
    g.hud.toast('Ambulance dispatched · Wait here on foot', 'info', 3400);
  }

  dispatch(patient) {
    const g = this.game;
    if (this.phase !== 'idle' || this.cooldown > 0 || g.state !== 'playing') return false;
    if (patient !== g.player && (patient.role !== 'civ' || distance(patient,g.player) > 85)) return false;
    const route = responseRoute(g, patient);
    if (!route) return false;
    const v = this.van = g.vehicles.create('ambulance', null, 'ems');
    v.setKinematic(true);
    v.place(route.x, route.z, Math.atan2(route.dx,route.dz));
    v.driver = 'medic';
    v.siren = true;
    this.patient = patient;
    this.site = { x:patient.x, z:patient.z };
    this.route = route;
    this.age = this.blocked = this.travelled = 0;
    this.phase = 'approach';
    if (patient !== g.player) {
      patient.awaitingMedic = true;
      if (distance(patient,g.player) < 28) g.hud.toast('Ambulance on the way', 'info', 1800);
    }
    return true;
  }

  releaseStretcher() {
    if(this.patient)this.patient.onStretcher=false;
    this.stretcher?.removeFromParent();
  }

  reset() {
    this.releaseStretcher();
    if (this.patient?.awaitingMedic) this.patient.awaitingMedic = false;
    if (this.van) {
      this.van.siren = false;
      this.van.driver = null;
      // VehicleManager retires wrecks after their normal cooldown.
      if (!this.van.wrecked) this.game.vehicles.remove(this.van);
      else this.van.setKinematic(false);
    }
    this.medic?.destroy();
    this.medic2?.destroy();
    this.patient = this.van = this.medic = this.medic2 = null;
    this.phase = 'idle';
    this.cooldown = 0;
  }

  finish() {
    this.reset();
    this.cooldown = 4;
  }

  fixedStep(dt) {
    const v = this.van;
    if (!v || v.wrecked) return;
    if (this.phase !== 'approach' && this.phase !== 'depart') return;
    const { dx,dz,stop,exit,approach } = this.route;
    const arriving = this.phase === 'approach';
    // At a dead end, back out along the clear approach instead of entering water.
    const reverse = !arriving && exit < 42;
    const sign = reverse ? -1 : 1;
    const remaining = arriving ? (stop.x-v.x)*dx + (stop.z-v.z)*dz
      : (reverse ? approach-10 : Math.min(exit,100)) - this.travelled;
    const gap = responseGap(this.game, v, sign*dx, sign*dz);
    const clear = Math.max(0, Math.min(remaining, gap - 1.4));
    const limit = Math.min(reverse ? 6 : 14, Math.sqrt(12 * clear));
    const speed = Math.abs(v.speed);
    v.braking = limit < speed || clear < .2;
    v.speed = sign * Math.min(speed + clamp(limit-speed, -10*dt, 4.6*dt), clear/dt);
    v.kinematicStep(dt);
    if (!arriving) this.travelled += Math.abs(v.speed)*dt;
    this.blocked = Math.abs(v.speed) < .25 ? this.blocked + dt : 0;
    if (remaining > .2 && this.blocked < 2.6) return;
    v.speed = v.vx = v.vz = 0;
    v.braking = true;
    if (arriving) this.phase = 'arrived';
    else this.phase = 'finished';
  }

  // The crew can finish on foot if a queue blocks the last stretch.
  disembark() {
    const { dx, dz } = this.route;
    const v = this.van, p = this.patient;
    const side = Math.sign((p.x-v.x)*dz - (p.z-v.z)*dx) || 1;
    for (const offset of [side, -side]) {
      const x = v.x + dx*1.5 + dz*offset*1.85;
      const z = v.z + dz*1.5 - dx*offset*1.85;
      if (!this.walkable(x,z)) continue;
      this.door = { x,z };
      this.medic = new Pedestrian(this.game, 'medic', PARAMEDIC_OUTFIT);
      this.medic.spawn(x, z, Math.atan2(p.x-x,p.z-z));
      const x2 = x - dx * 1.15, z2 = z - dz * 1.15;
      if (this.walkable(x2, z2)) {
        this.medic2 = new Pedestrian(this.game, 'medic', PARAMEDIC_OUTFIT);
        this.medic2.spawn(x2, z2, Math.atan2(p.x - x2, p.z - z2));
      }
      this.phase = 'walk';
      v.siren = false;
      return;
    }
  }

  walkable(x,z) {
    const { layout, vehicles } = this.game;
    if (layout.insideBuilding(x,z,.4) || layout.inWater(x,z)) return false;
    return !vehicles.list.some(v => v.active && dist2(x,z,v.x,v.z)<7**2 && v.distTo(x,z)<.48);
  }

  walkTo(point, radius, dt) {
    const m = this.medic;
    const d = distance(m,point);
    m.speed = 0;
    if (d <= radius + .015) return true;
    const speed = Math.min(4.25, d * 2.5);
    const forward = Math.atan2(point.x-m.x, point.z-m.z);
    const probe = Math.min(.85,d-radius);
    for (const offset of [0, .55,-.55, 1,-1, 1.55,-1.55]) {
      const dx = Math.sin(forward+offset), dz = Math.cos(forward+offset);
      if (!this.walkable(m.x+dx*probe, m.z+dz*probe)) continue;
      const step = Math.min(speed*dt,d-radius);
      m.move(dx*step, dz*step);
      m.speed = speed;
      m.faceTo(m.x+dx,m.z+dz,14,dt);
      return false;
    }
    return false;
  }

  leave() {
    this.releaseStretcher();
    if (this.patient?.awaitingMedic) this.patient.awaitingMedic = false;
    this.patient = null;
    if (this.medic) {
      this.medic.gesture = null;
      this.phase = 'return';
    } else this.phase = 'depart';
    this.age = this.blocked = this.travelled = 0;
  }

  treat() {
    const g = this.game, p = this.patient;
    if (p === g.player) {
      const points = Math.min(CARE_HP,100-p.health);
      const fee = g.mission?.freeCare ? 0 : CALL_FEE;
      if (points > 0 && (!fee || g.economy.spend(fee))) {
        if (!fee) g.mission.freeCare = false;
        p.heal(points);
        g.hud.toast(`Treatment complete · +${Math.round(points)} HP · $${fee}`, 'good', 2400);
      } else if (points > 0) g.hud.toast('Not enough cash for treatment', 'warn', 1800);
    } else {
      this.phase='carry';
      this.medic.gesture=null;
      p.onStretcher=true;
      this.stretcher ??= new THREE.Mesh(new THREE.BoxGeometry(.73,.13,2.08),
        new THREE.MeshStandardMaterial({color:0xf59b39}));
      p.model.group.add(this.stretcher);
      this.stretcher.position.set(0,-.04,-.91);
      if (distance(g.player,p)<24) g.hud.toast('Patient stabilized', 'good', 1800);
      return;
    }
    this.leave();
  }

  update(dt) {
    this.cooldown = Math.max(0,this.cooldown-dt);
    const g = this.game, v = this.van;
    if (!v) return;
    this.age += dt;
    const p = this.patient;
    if (v.wrecked || this.phase === 'finished' || distance(g.player,v)>175 || this.age>46) {
      if (p === g.player) g.hud.toast('Ambulance unavailable · No charge', 'warn', 2000);
      this.finish();
      return;
    }
    if (this.medic && !this.medic.alive) {
      this.medic.animate(dt,g.camera.position,g.drawDistanceSq);
      if (p === g.player) g.hud.toast('Treatment interrupted · No charge', 'warn', 2000);
      if (p) this.leave();
      this.medic.deadT += dt;
      if (this.medic.deadT > 6) this.finish();
      return;
    }
    if (p === g.player && (!p.alive || p.inVehicle || p.swimming || g.police.wanted ||
        distance(p,this.site)>10 || p.health>=100)) {
      g.hud.toast('Ambulance call cancelled · No charge', 'info', 1800);
      this.leave();
    } else if (p && p !== g.player && (!p.active || !p.awaitingMedic || p.alive)) {
      this.leave();
    }
    if (this.phase === 'arrived') this.disembark();
    const m = this.medic;
    if (!m) return;
    if(this.phase==='carry'){
      const loaded=this.walkTo(this.door,.48,dt);
      p.yaw=m.yaw;
      p.x=m.x-.38*Math.sin(m.yaw);
      p.z=m.z-.38*Math.cos(m.yaw);
      if (this.medic2) {
        this.medic2.x = m.x - 1.25 * Math.sin(m.yaw);
        this.medic2.z = m.z - 1.25 * Math.cos(m.yaw);
        this.medic2.yaw = m.yaw;
        this.medic2.speed = m.speed;
      }
      if(loaded){
        p.despawn();
        this.leave();
      }
    } else if (this.phase === 'return') {
      if (this.walkTo(this.door,.48,dt)) {
        m.destroy();
        this.medic2?.destroy();
        this.medic = this.medic2 = null;
        this.phase = 'depart';
        this.age = this.blocked = 0;
        return;
      }
    } else {
      // The collapse animation puts the chest behind the standing origin.
      const point = p === g.player ? p : {x:p.x - 1.15*Math.sin(p.yaw),z:p.z - 1.15*Math.cos(p.yaw)};
      const reach = p === g.player ? 1.25 : .72;
      if (this.walkTo(point,reach+.04,dt)) {
        m.faceTo(point.x,point.z,12,dt);
        if (this.phase !== 'care') {
          this.phase = 'care';
          this.care = 0;
          m.gesture = 'treat';
          if (p === g.player) g.hud.toast('First aid · Stay still', 'info', 2000);
        }
        this.care += dt;
        if (this.care >= CARE_SECONDS) this.treat();
      } else {
        this.phase = 'walk';
        m.gesture = null;
      }
    }
    m.animate(dt,g.camera.position,g.drawDistanceSq);
    if (this.medic2) {
      if (this.phase !== 'carry') {
        const sx = m.x - Math.sin(m.yaw) * 1.1 + Math.cos(m.yaw) * 0.7;
        const sz = m.z - Math.cos(m.yaw) * 1.1 - Math.sin(m.yaw) * 0.7;
        this.medic2.x = sx; this.medic2.z = sz;
        this.medic2.yaw = m.yaw;
        this.medic2.speed = m.speed;
        this.medic2.gesture = this.phase === 'care' ? 'checkWatch' : null;
      }
      this.medic2.animate(dt, g.camera.position, g.drawDistanceSq);
    }
  }
}
