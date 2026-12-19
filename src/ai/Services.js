import * as THREE from 'three';
import { responseRoute, responseGap } from './ResponseRoute.js';
import { DEPOT, COAST_STOPS } from '../world/Transit.js';
import { Pedestrian } from './Pedestrian.js';

const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

export class Services {
  constructor(game){
    this.g=game;
    this.stream=new THREE.Mesh(new THREE.BoxGeometry(.13,.13,1),
      new THREE.MeshBasicMaterial({color:0x99e7ff,transparent:true,opacity:.72}));
    this.winchLine=new THREE.Mesh(new THREE.BoxGeometry(.05,.05,1),
      new THREE.MeshBasicMaterial({color:0x363d46}));
    this.crew=null;
    this.cooldown=0;
  }
  spray(v,p){
    const m=this.stream;
    if(!m.parent)this.g.scene.add(m);
    const sx = this.crew ? this.crew.x : v.x, sz = this.crew ? this.crew.z : v.z;
    const sy = this.crew ? 1.15 : 1.65;
    m.position.set((sx+p.x)/2,sy,(sz+p.z)/2);
    m.lookAt(p.x,0.9,p.z);
    m.scale.z=Math.max(0.5, Math.hypot(1.0,distance({x:sx,z:sz},p)));
  }
  winch(v,p){
    const m=this.winchLine;
    if(!m.parent)this.g.scene.add(m);
    m.position.set((v.x+p.x)/2,0.75,(v.z+p.z)/2);
    m.lookAt(p.x,0.55,p.z);
    m.scale.z=Math.max(0.5,distance(v,p));
  }
  reset(){
    this.endJob();
    this.dismiss();
    this.workTruck=null;
  }
  dismiss(){
    const v=this.truck;
    const w=this.target;
    this.stream.removeFromParent();
    this.winchLine.removeFromParent();
    this.crew?.destroy();
    this.crew=null;
    if (w && w.towed) {
      w.towed = false;
      if (w.group) w.group.position.y = this.g.layout?.groundY ? this.g.layout.groundY(w.x, w.z) : 0;
      w.setKinematic?.(false);
    }
    if(v&&this.g.vehicles.list.includes(v)){
      v.siren=false;
      v.driver=null;
      if(v.wrecked)v.setKinematic(false);
      else this.g.vehicles.remove(v);
    }
    this.truck=this.target=null;
    this.phase='work';
    this.haulT=0;
    this.cooldown=2;
  }
  dispatch(){
    const g=this.g;
    this.cooldown=2;
    for(const w of g.vehicles.list){
      if(!w.active||!w.wrecked||w.towed||w.driver||w.flooded||distance(g.player,w)>84)continue;
      const route=responseRoute(g,w);
      if(!route)continue;
      const v=g.vehicles.create(w.extinguished?'towtruck':'firetruck',null,'ems');
      v.setKinematic(true);
      v.place(route.x,route.z,Math.atan2(route.dx,route.dz));
      v.driver='medic';
      v.siren=true;
      this.truck=v;
      this.target=w;
      this.route=route;
      this.phase='work';
      this.elapsed=this.work=this.haulT=0;
      break;
    }
  }
  fixedStep(dt){
    const v=this.truck;
    if(!v||v.wrecked)return;
    if (this.phase === 'haul') {
      const dx = DEPOT.x - v.x, dz = DEPOT.z - v.z;
      const dist = Math.max(0.01, Math.hypot(dx, dz));
      v.yaw = Math.atan2(dx / dist, dz / dist);
      v.speed = Math.min(v.speed + 6 * dt, 13);
      v.kinematicStep(dt);
      const w = this.target;
      if (w && w.towed) {
        const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
        w.x = v.x - sy * 1.4;
        w.z = v.z - cy * 1.4;
        w.yaw = v.yaw;
        w.body?.setTranslation?.({ x: w.x, y: 1.05, z: w.z }, true);
        if (w.group) {
          w.group.position.set(w.x, (this.g.layout?.groundY ? this.g.layout.groundY(w.x, w.z) : 0) + 1.05, w.z);
          w.group.rotation.y = v.yaw;
        }
      }
      return;
    }
    const {dx,dz,stop}=this.route;
    const remaining=(stop.x-v.x)*dx+(stop.z-v.z)*dz;
    const clear=Math.max(0,Math.min(remaining,responseGap(this.g,v,dx,dz)-1.7));
    v.speed=this.work>0?0:Math.min(v.speed+5*dt,14,clear/dt,Math.sqrt(12*clear));
    v.kinematicStep(dt);
  }
  update(dt){
    const g=this.g;
    if(this.job)return this.updateJob(dt);
    const v=this.truck,w=this.target;
    if(!v){
      this.cooldown-=dt;
      if(this.cooldown<=0)this.dispatch();
      return;
    }
    if (this.phase === 'haul') {
      this.haulT += dt;
      if (!w || !w.active || !g.vehicles.list.includes(w) || v.wrecked) {
        return this.dismiss();
      }
      const outOfSight = distance(g.player, v) > 95 || distance(v, DEPOT) < 12 || this.haulT > 16;
      if (outOfSight) {
        w.towed = false;
        w.wreckTimer = -21;
        g.vehicles.retire(w, g.camera.position);
        this.dismiss();
      }
      return;
    }
    this.elapsed+=dt;
    if(!w.active||!w.wrecked||!g.vehicles.list.includes(w)||v.wrecked||
      distance(g.player,w)>135||this.elapsed>25)return this.dismiss();
    if(v.speed>.4||distance(v,w)>(w.extinguished?11:19))return;
    this.work+=dt;
    if(!w.extinguished){
      if(!this.crew&&g.assets?.mat&&g.layout){
        const ff=new Pedestrian(g,'civ',{shirt:0xb3261e,pants:0x1f2630,hat:'cap',hatColor:0xf2b705,boots:true});
        const sideX=v.x+Math.cos(v.yaw)*1.9, sideZ=v.z-Math.sin(v.yaw)*1.9;
        ff.spawn(sideX,sideZ,Math.atan2(w.x-sideX,w.z-sideZ));
        ff.gesture='treat';
        this.crew=ff;
      }
      this.crew?.faceTo?.(w.x,w.z,10,dt);
      this.crew?.animate?.(dt,g.camera?.position||{x:0,y:0,z:0},g.drawDistanceSq||40000);
      this.spray(v,w);
      if(Math.floor(this.work*8)!==Math.floor((this.work-dt)*8))g.fx?.steam?.(w.x,1.1,w.z,0.8,1.1);
    } else {
      this.winch(v,w);
      // Smoothly pull wreck slightly toward towtruck flatbed during winch sequence
      const d = Math.max(2.5, distance(v, w));
      w.x += ((v.x - w.x) / d) * Math.min(dt * 1.4, Math.max(0, d - 3.5));
      w.z += ((v.z - w.z) / d) * Math.min(dt * 1.4, Math.max(0, d - 3.5));
    }
    if(this.work<3)return;
    if(!w.extinguished){
      w.extinguished=true;
      w.wreckTimer=Math.max(w.wreckTimer,22);
      this.dismiss();
    }else{
      // Move winched wreck onto the tow truck flatbed and drive toward the depot
      this.winchLine.removeFromParent();
      w.towed = true;
      w.setKinematic?.(true);
      this.phase = 'haul';
      this.haulT = 0;
    }
  }
  start(id, opts = {}){
    const g=this.g;
    if(!g.life.canTravel)return false;
    const free=p=>!g.vehicles.list.some(v=>v.active&&v!==this.workTruck&&distance(v,p)<7);
    const start=[0,9,-9].map(n=>({...DEPOT,x:DEPOT.x+n})).find(free);
    const target=COAST_STOPS.slice(1,5).find(free);
    if(!start||!target)return false;
    this.dismiss();
    g.life.park();
    const old=this.workTruck;
    if(old&&g.vehicles.list.includes(old)&&!old.wrecked)g.vehicles.remove(old);
    const v=this.workTruck=g.vehicles.create(id,null,'depot');
    v.place(start.x,start.z,start.yaw);
    g.vehicles.enter(v);
    g.player.followVehicle(0);
    g.cam.yaw=start.yaw;
    v.siren=true;
    const simplified = opts.simplified ?? !!g.input?.touch;
    this.job={v,target,car:null,patient:null,work:0,age:0,simplified,stage:'arrive',coolPct:0,stretcherLoaded:false};
    if(id==='ambulance'){
      const p=this.job.patient=new Pedestrian(g);
      p.spawn(target.x,target.z+2,0);
      p.state='down';
      p.alive=false;
    }else{
      const car=this.job.car=g.vehicles.create('sedan',0x515463,'ems');
      car.setKinematic(true);
      car.place(target.x,target.z,Math.PI/2);
    }
    g.waypoint={...target};
    g.resume();
    g.hud.subtitle(
      simplified
        ? 'Respond at '+target.name+' · Stop within 12 m for four seconds'
        : (id==='ambulance'
            ? 'Respond at '+target.name+' · Park safely, walk to patient, then deliver to hospital'
            : 'Respond at '+target.name+' · Park safely, aim hose & cool the fire'),
      6500,
    );
    return true;
  }
  updateJob(dt){
    const g=this.g,j=this.job,{v,target,car,patient}=j;
    j.age+=dt;
    const validVeh = j.simplified
      ? g.player.inVehicle === v
      : (g.player.inVehicle === v || g.player.inVehicle == null);
    if(!g.player.alive||v.wrecked||!validVeh||j.age>150||car?.wrecked){
      g.hud.toast('Dispatch cancelled','warn',2000);
      return this.endJob();
    }
    patient?.animate(dt,g.camera.position,g.drawDistanceSq);
    if(car&&j.coolPct<100&&distance(v,car)<100&&Math.floor(j.age*12)!==Math.floor((j.age-dt)*12)){
      g.fx.fire(car.x,1,car.z);
      g.fx.smoke(car.x,1.3,car.z);
    }

    if (j.simplified) {
      if(distance(v,target)>12||Math.abs(v.speed)>1){
        this.stream.removeFromParent();
        j.work=0;
        return;
      }
      if(!j.work)g.hud.subtitle(car?'Extinguishing fire':'Giving first aid',3900);
      if(car)this.spray(v,car);
      j.work+=dt;
      if(j.work>=4){
        this.endJob();
        g.economy.add(350,'dispatch');
        g.hud.toast('Call completed · +$350','good',2600);
        g.saveGame(true);
      }
      return;
    }

    // Hands-on desktop emergency tasks (a parked truck alone earns no payout)
    if (patient) {
      if (j.stage === 'arrive') {
        if (distance(v, target) <= 12 && Math.abs(v.speed) < 1 && g.player.inVehicle === v) {
          j.stage = 'patient';
          g.hud.subtitle('Scene secured · Exit ambulance and walk to patient', 4500);
        }
        return;
      }
      if (j.stage === 'patient') {
        if (!g.player.inVehicle && distance(g.player, patient) < 2.8) {
          j.stretcherLoaded = true;
          patient.destroy();
          j.patient = null;
          j.stage = 'deliver';
          const hosp = g.layout.specials.hospital.marker;
          g.waypoint = { x: hosp.x, z: hosp.z };
          g.hud.subtitle('Patient on stretcher · Drive ambulance to St. Marina Hospital', 5000);
        }
        return;
      }
      if (j.stage === 'deliver') {
        const hosp = g.layout.specials.hospital.marker;
        if (g.player.inVehicle === v && distance(v, hosp) <= 12 && Math.abs(v.speed) < 1.2) {
          this.endJob();
          g.economy.add(350, 'dispatch');
          g.hud.toast('Patient delivered · +$350', 'good', 2600);
          g.saveGame(true);
        }
      }
      return;
    }

    // Firefighter hands-on call: park safely -> aim hose & cool site
    if (car) {
      if (j.stage === 'arrive') {
        if (distance(v, target) <= 14 && Math.abs(v.speed) < 1 && g.player.inVehicle === v) {
          j.stage = 'hose';
          g.hud.subtitle('Truck parked · Hold Fire/Interact to aim hose and cool the wreck', 4500);
        }
        return;
      }
      if (j.stage === 'hose') {
        const aiming = !!g.input?.isActionDown?.('attack') || !!g.input?.isActionDown?.('interact');
        if (aiming && distance(g.player, car) < 18) {
          this.spray(v, car);
          j.coolPct = Math.min(100, j.coolPct + dt * 38);
          if (Math.floor(j.age * 8) !== Math.floor((j.age - dt) * 8)) g.fx?.steam?.(car.x, 1.1, car.z, 0.8, 1.1);
          if (j.coolPct >= 100) {
            this.endJob();
            g.economy.add(350, 'dispatch');
            g.hud.toast('Site cooled · +$350', 'good', 2600);
            g.saveGame(true);
          }
        } else {
          this.stream.removeFromParent();
        }
      }
    }
  }
  endJob(){
    if(!this.job)return;
    const {v,car,patient}=this.job;
    v.siren=false;
    patient?.destroy();
    if(car&&this.g.vehicles.list.includes(car))this.g.vehicles.remove(car);
    this.stream.removeFromParent();
    this.g.waypoint=null;
    this.job=null;
  }
}
