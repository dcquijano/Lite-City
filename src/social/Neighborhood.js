import * as THREE from 'three';
import { CharacterModel } from '../player/CharacterModel.js';
import { COAST_STOPS } from '../world/Transit.js';
import { ResidentRoutines } from './ResidentRoutines.js';

export const BUS_CAPACITY = 8;

function nearest(list, p, limit, valid = () => true) {
  let result;
  for (const item of list) {
    const d = (item.x-p.x)**2 + (item.z-p.z)**2;
    if (d < limit*limit && valid(item)) { result=item; limit=Math.sqrt(d); }
  }
  return result;
}

// A fixed cast of background actors. Reuse their skeletons between districts.
export class Neighborhood {
  constructor(game) {
    this.g=game;
    this.cast=[0xe8732a,0x2e9aa8,0x7b3fa8,0xf2c230].map(shirt=>{
      const actor=new CharacterModel(game.assets,{shirt});
      game.scene.add(actor.group);
      return actor;
    });
    const phone=new THREE.Mesh(new THREE.BoxGeometry(.087,.16,.019),
      new THREE.MeshStandardMaterial({color:0x172430,emissive:0x205871}));
    this.cast[0].handR.add(phone);
    this.umbrellas=[0xe26845,0x348cc3,0xffc341,0x794398].map(color=>{
      const cap=new THREE.Mesh(new THREE.ConeGeometry(.76,.32,10),new THREE.MeshStandardMaterial({color,side:THREE.DoubleSide}));
      const rod=new THREE.Mesh(new THREE.CylinderGeometry(.017,.017,.95),new THREE.MeshStandardMaterial({color:0x434856}));
      rod.position.set(.22,-.45,.08);
      cap.add(rod);
      cap.position.y=2.04;
      return cap;
    });
    this.doors=game.layout.buildings.filter(b=>b.y0===0 && b.storefront && b.w>=11).map(b=>({x:b.x,z:b.z+b.d/2+.2}));
    this.routines = new ResidentRoutines();
    this.residentModels = new Map();
    for (const r of this.routines.residents) {
      const m = new CharacterModel(game.assets, r.outfit);
      m.group.visible = false;
      this.residentModels.set(r.id, m);
    }
    this.busPassengers = new WeakMap();
    this.stopQueues = new Map();
    this._nextRiderId = 1;
    this.reset();
  }
  reset() {
    this.bus=this.lastStop=this.partner=this.door=this.bench=null;
    this.busPhase = 'idle'; // idle | exiting | boarding
    this.doorBlocked = false;
    this.timer=this.progress=0;
    this._initStopQueues();
    for(const a of this.cast){this.g.scene.add(a.group);a.group.visible=false;}
    for(const m of this.residentModels.values()){m.group.removeFromParent();m.group.visible=false;}
    for(const u of this.umbrellas)u.removeFromParent();
  }

  _initStopQueues() {
    this.stopQueues.clear();
    const stopNames = COAST_STOPS.map((s) => s.name);
    for (let i = 0; i < COAST_STOPS.length; i++) {
      const s = COAST_STOPS[i];
      const q = [];
      for (let k = 0; k < 2; k++) {
        const dest = stopNames[(i + 1 + (i === 0 ? 0 : k)) % stopNames.length];
        q.push({ id: this._nextRiderId++, dest });
      }
      this.stopQueues.set(s.name, q);
    }
  }

  getBusManifest(bus) {
    if (!bus) return [];
    let list = this.busPassengers.get(bus);
    if (!list) {
      list = [];
      this.busPassengers.set(bus, list);
    }
    return list;
  }

  isDoorwayBlocked(bus) {
    if (!bus) return false;
    const dx = bus.x + 1.8 * Math.cos(bus.yaw) + 3 * Math.sin(bus.yaw);
    const dz = bus.z - 1.8 * Math.sin(bus.yaw) + 3 * Math.cos(bus.yaw);
    const p = this.g?.player;
    if (p && !p.inVehicle && Math.hypot(p.x - dx, p.z - dz) < 1.35) return true;
    const pool = this.g?.peds?.pool || [];
    for (const ped of pool) {
      if (ped.active && ped.alive && Math.hypot(ped.x - dx, ped.z - dz) < 1.05) return true;
    }
    return false;
  }
  place(a,x,z,yaw,dt,speed=0,seated=false) {
    a.group.visible=true;
    a.group.position.set(x,this.g.layout.characterY(x,z),z);
    a.group.rotation.y=yaw;
    a.update(dt,{speed,drive:seated,lod:0});
  }
  update(dt) {
    const g=this.g,p=g.player,[reader,friend,shopper,rider]=this.cast;
    const focus = g.activeFocus || p;
    this.routines.step(dt, {
      hour: g.env?.hour ?? 12,
      rainF: g.env?.rainF ?? 0,
      roadClosed: !!g.traffic?.closedNodes?.size,
      busDelayed: false,
    });
    for (const r of this.routines.residents) {
      const m = this.residentModels.get(r.id);
      if (!m) continue;
      const nearby = Math.hypot(r.x - focus.x, r.z - focus.z) < 55;
      r.visible = nearby;
      m.group.visible = nearby;
      if (nearby) {
        if (m.group.parent !== g.scene) g.scene.add(m.group);
        this.place(m, r.x, r.z, r.yaw, dt, r.speed, false);
      } else if (m.group.parent) {
        m.group.removeFromParent();
      }
    }
    this.timer-=dt;
    if(this.timer<=0){
      this.timer=.65;
      this.bench=nearest(g.layout.props.benches,p,42);
      this.door=nearest(this.doors,p,42);
      const walking=a=>a?.active && a.alive && a.state==='walk';
      if(!walking(this.partner)||Math.hypot(this.partner.x-p.x,this.partner.z-p.z)>38)
        this.partner=nearest(g.peds.pool,p,32,walking);
      let i=0;
      for(const u of this.umbrellas)u.removeFromParent();
      if(g.env.rainF>.2)for(const a of g.peds.pool){
        if(walking(a)&&Math.hypot(a.x-p.x,a.z-p.z)<35)a.model.group.add(this.umbrellas[i++]);
        if(i===this.umbrellas.length)break;
      }
    }
    for(const a of this.cast)a.group.visible=false;
    const b=this.bench;
    if(b){
      this.place(reader,b.x,b.z,b.yaw,dt,0,true);
      reader.armR.rotation.set(-.8,0,-.15);
      reader.bones[8].rotation.set(-1.65,0,.4);
      reader.headBone.rotation.x=.25+.08*Math.sin(g.time);
    }
    const a=this.partner;
    if(a?.active&&a.state==='walk'&&a.alive) {
      // Paired pedestrians walk side-by-side when clear, and fall into single-file around obstacles before regrouping.
      const sx = a.x + 0.85 * Math.cos(a.yaw), sz = a.z - 0.85 * Math.sin(a.yaw);
      const blocked = g.layout.insideBuilding(sx, sz, 0.3);
      const px = blocked ? a.x - 0.9 * Math.sin(a.yaw) : sx;
      const pz = blocked ? a.z - 0.9 * Math.cos(a.yaw) : sz;
      this.place(friend, px, pz, a.yaw, dt, a.speed || 1.35);
    }
    const t=g.time%12;
    if(this.door && (t<3||t>9))
      this.place(shopper,this.door.x,this.door.z+Math.abs(t<3?3-t:t-9),t<3?Math.PI:0,dt,1);
    if(!this.bus)this.bus=nearest(g.vehicles.list,p,48,v=>v.active&&v.typeId==='bus'&&!v.wrecked&&Math.abs(v.speed)<.6&&nearest(COAST_STOPS,v,9));
    const bus=this.bus;
    if(!bus)return;
    if(!bus.active||bus.wrecked||Math.hypot(bus.x-p.x,bus.z-p.z)>110){
      bus.doorBusy = false;
      g.scene.add(rider.group);
      this.bus=this.lastStop=null;
      this.progress=0;
      this.busPhase='idle';
      this.doorBlocked=false;
      return;
    }
    const manifest = this.getBusManifest(bus);
    const stop=nearest(COAST_STOPS,bus,9);
    if(!stop)this.lastStop=null;

    // Show seated onboard passenger when moving or idle between stops
    const showSeated = () => {
      if (manifest.length > 0 && bus.tilt) {
        if (rider.group.parent !== bus.tilt) bus.tilt.add(rider.group);
        rider.group.position.set(-.55, .55, -1.5);
        rider.group.rotation.y = 0;
        rider.group.visible = true;
        rider.update(dt, { drive: true });
      }
    };

    if(!stop||Math.abs(bus.speed)>.6){
      bus.doorBusy=false;
      this.progress=0;
      this.busPhase='idle';
      this.doorBlocked=false;
      showSeated();
      return;
    }

    if (stop === this.lastStop && this.busPhase === 'idle') {
      bus.doorBusy = false;
      showSeated();
      return;
    }

    const queue = this.stopQueues.get(stop.name) || [];
    const exitingIdx = manifest.findIndex((r) => r.dest === stop.name);

    // Choose phase: exit-first, then board queued passengers up to BUS_CAPACITY
    if (this.busPhase === 'idle') {
      if (exitingIdx >= 0) this.busPhase = 'exiting';
      else if (queue.length > 0 && manifest.length < BUS_CAPACITY) this.busPhase = 'boarding';
      else {
        this.lastStop = stop;
        bus.doorBusy = false;
        showSeated();
        return;
      }
      this.progress = this.busPhase === 'exiting' ? 1 : 0;
    }

    if (this.isDoorwayBlocked(bus)) {
      bus.doorBusy = true;
      this.doorBlocked = true;
      return;
    }
    this.doorBlocked = false;

    if(rider.group.parent!==g.scene)g.scene.add(rider.group);
    bus.doorBusy = true;
    const stepRate = this.busPhase === 'exiting' ? -dt * 1.25 : dt;
    this.progress=THREE.MathUtils.clamp(this.progress+stepRate,0,1);
    const side=3.4-2.4*this.progress;
    this.place(rider,bus.x+side*Math.cos(bus.yaw)+3*Math.sin(bus.yaw),
      bus.z-side*Math.sin(bus.yaw)+3*Math.cos(bus.yaw),bus.yaw+(this.busPhase==='exiting'?1:-1)*Math.PI/2,dt,2);

    if (this.busPhase === 'exiting' && this.progress === 0) {
      if (exitingIdx >= 0) manifest.splice(exitingIdx, 1);
      // Replenish a departing passenger into the stop's next queue so stops stay active
      const stopNames = COAST_STOPS.map((s) => s.name).filter((n) => n !== stop.name);
      if (queue.length < 4 && stopNames.length) {
        queue.push({ id: this._nextRiderId++, dest: stopNames[this._nextRiderId % stopNames.length] });
      }
      this.busPhase = manifest.some((r) => r.dest === stop.name) ? 'idle' : 'done';
    } else if (this.busPhase === 'boarding' && this.progress === 1) {
      if (queue.length > 0 && manifest.length < BUS_CAPACITY) {
        manifest.push(queue.shift());
      }
      this.busPhase = (queue.length > 0 && manifest.length < BUS_CAPACITY) ? 'idle' : 'done';
    }

    if (this.busPhase === 'done') {
      bus.doorBusy = false;
      this.lastStop = stop;
      this.busPhase = 'idle';
      this.progress = 0;
      if (manifest.length > 0) showSeated();
      else {
        rider.group.removeFromParent();
        rider.group.visible = false;
        g.scene.add(rider.group);
      }
    }
  }
}
