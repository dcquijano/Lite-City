import * as THREE from 'three';
import { TestCourse, deck, courseHeight } from '../vehicles/TestCourse.js';
import { bindingLabel } from '../core/Input.js';
import { clamp } from '../utils/math.js';

export const ramps=[-175,105].map((x,i)=>({x,z:140,label:(i?'East':'West')+' ramp · 2.2 m',icon:'P',color:'#5ed8ff'}));
const floor=x=>-20+Math.max(0,Math.abs(x+35)-112)*.22;
const bay={x:-35,z:146};
export function nearRamp(g){
  const p=g.player;
  return g.life.canTravel&&ramps.find(r=>Math.hypot(p.x-r.x,p.z-r.z)<6.9);
}
export function rampMarkers(g){
  for(const r of ramps){
    for(const s of [-1,1])g.excursions.box(g.scene,r.x,2.3,r.z+s*7.2,.54,4.6,.5,0x1a647c);
    g.excursions.box(g.scene,r.x,4.6,r.z,1,.48,15,0x48b8d3);
    g.excursions.box(g.scene,r.x,.07,r.z,1,.02,12,0xe8c85d);
  }
}
export function enterRamp(g,r){
  const v=g.player.inVehicle;
  if(v&&(!v.owned||v.type.half[1]*2+.45>2.2||Math.abs(v.speed)>3)){
    g.hud.toast('Stop in an owned vehicle under 2.2 m, or enter on foot','warn',2400);
    return;
  }
  g.vehicles.syncOwnedRecords();
  g.excursions.start('tunnel',{v,r});
}

function buildTunnel(t){
  const box=(...a)=>t.box(t.root,...a);
  for(const [x0,x1] of [[-186,-147],[-147,-52],[-52,-18],[-18,77],[77,116]]){
    const width=x0===-52?20:11;
    const y0=floor(x0),y1=floor(x1),angle=Math.atan2(y1-y0,x1-x0);
    const beam=(z,y,h,d,color)=>box((x0+x1)/2,(y0+y1)/2+y,z,Math.hypot(x1-x0,y1-y0),h,d,color).rotation.z=angle;
    beam(140,-.2,.4,width,0x49525f);
    beam(140,3.7,.3,width,0x283548);
    for(const sign of [-1,1]){
      beam(140+sign*width/2,1.8,3.8,.2,0x74818b);
      beam(140+sign*width/2,1,.29,.27,sign===1?0x47dfe3:0xf5c24a);
      if(width===20)for(const x of [x0,x1])box(x,-18.2,140+sign*7.7,.3,3.6,4.6,0x607585);
    }
  }
  for(let x=-180;x<114;x+=7){
    box(x,floor(x)+.04,140,3,.04,.14,0xfff9cb);
    box(x,floor(x)+3.48,140,.4,.08,6,0xfff4ce);
  }
  box(bay.x,-19.96,bay.z,8,.04,4,0x159194);
  for(const x of [-39,-31])box(x,-19.94,146,.12,.055,5,0xffefab);
  for(const x of [-165,-35,95]){
    const light=new THREE.PointLight(0xffe3ae,26,28);
    light.position.set(x,floor(x)+2.9,140);
    t.root.add(light);
  }
}
function buildCourse(t){
  const box=(...a)=>t.box(t.root,...a);
  for(let i=1;i<deck.length;i++){
    const [a,y]=deck[i-1],[b,h]=deck[i];
    if(b===a)continue;
    const length=Math.hypot(b-a,h-y);
    box(0,260+(y+h)/2-.16,(a+b)/2,16,.32,length,0x56616a).rotation.x=-Math.atan2(h-y,b-a);
    for(const x of [-7.9,7.9])box(x,260+(y+h)/2+.26,(a+b)/2,.18,.52,length,0xe2af3b).rotation.x=-Math.atan2(h-y,b-a);
  }
  box(3.95,260.11,19.5,7,.22,17,0xe7c17b);
  for(let z=157;z<201;z+=9)box(0,257,z,14,11.8,1.5,0x536c7b);
  for(let z=1;z<250;z+=5)for(const x of [-5,5])box(x,260.045+courseHeight(x,z),z,.12,.03,1.4,0xffffff);
}

export class RoadActivity {
  constructor(t,options){
    this.t=t;
    const g=t.g;
    t.root.position.set(0,0,0);
    this.course=t.active==='course';
    if(this.course){
      buildCourse(t);
      this.car=g.vehicles.create('sedan',0xd55631,'ems');
      this.pose=new TestCourse(options.vertical);
      this.driving=true;
    }else{
      buildTunnel(t);
      const r=options.r;
      this.driving=!!options.v;
      this.parked=g.economy.vehicles.find(o=>o.underground)?.live;
      this.car=options.v||this.parked;
      this.pose={x:r.x,z:138.4,yaw:r.x<0?Math.PI/2:-Math.PI/2,v:0};
      if(this.parked){
        this.parked.group.visible=true;
        this.parked.group.position.set(bay.x,-20,bay.z);
        this.parked.group.rotation.set(0,Math.PI/2,0);
      }
      t.root.add(t.avatar.group);
    }
    if(this.car){
      this.car.setActive(false);
      this.car.group.visible=true;
    }
    this.update(0);
  }

  key(code){
    const t=this.t,g=t.g,p=this.pose;
    if(this.course){
      if(g.input.matches('interact',code))t.exit();
      if(g.input.matches('vehicle',code))p.reset();
      return;
    }
    if(g.input.matches('interact',code)){
      const exit=ramps.find(r=>Math.abs(p.x-r.x)<9);
      if(exit&&Math.abs(p.v)<2){
        if(this.driving&&g.vehicles.list.some(v=>v.active&&Math.hypot(v.x-exit.x,v.z-exit.z)<5)){
          g.hud.toast('Ramp occupied · wait or take the other exit','warn',1800);return;
        }
        this.street=exit;t.exit();
      }
    }
    if(!g.input.matches('vehicle',code))return;
    if(this.driving&&Math.abs(p.v)<2&&Math.abs(p.x-bay.x)<6&&!this.parked){
      this.parked=this.car;
      this.car.owned.underground=true;
      this.car.group.position.set(bay.x,-20,bay.z);
      this.car.group.rotation.set(0,Math.PI/2,0);
      Object.assign(p,{x:bay.x,z:143.4,v:0});
      this.driving=false;
    }else if(!this.driving&&this.car&&Math.hypot(p.x-bay.x,p.z-bay.z)<5.2){
      this.driving=true;this.parked=null;
      delete this.car.owned.underground;
      Object.assign(p,{x:bay.x,z:142.4,v:0,yaw:Math.sin(p.yaw)<0?-Math.PI/2:Math.PI/2});
    }
  }

  update(dt){
    const t=this.t,g=t.g,p=this.pose,i=g.input;
    const axis=(a,b)=>Number(i.isActionDown(a))-Number(i.isActionDown(b));
    const gas=axis('forward','back'),turn=axis('left','right');
    const use=i.touch?'USE':bindingLabel('interact'),change=i.touch?(this.driving?'EXIT':'CAR'):bindingLabel('vehicle');
    if(this.course){
      p.advance(dt,gas,turn,i.isActionDown('jump'));
      t.label.textContent=(p.vertical?'Suspension':'Level chassis')+' · '+Math.round(p.v*3.6)+' km/h · '+p.contacts+' tires down · '+change+' reset · '+use+' return';
    }else{
      const stopped=i.isActionDown('jump');
      p.v=THREE.MathUtils.damp(p.v,stopped?0:gas*(this.driving?19:5),stopped?9:4,dt);
      p.yaw+=turn*dt*(this.driving?1.4:2.7);
      const x=clamp(p.x+Math.sin(p.yaw)*p.v*dt,-180,110);
      const edge=Math.abs(x-bay.x)<14?(this.driving?7:9):(this.driving?3.15:4.8);
      const z=clamp(p.z+Math.cos(p.yaw)*p.v*dt,140-edge,140+edge);
      if(!this.parked||Math.abs(x-bay.x)> (this.driving?5:2.7)||z< (this.driving?143.4:144.6)){
        p.x=x;p.z=z;
      }else p.v=0;
      p.y=floor(p.x);
      p.pitch=-Math.atan((floor(p.x+1)-floor(p.x-1))*.5)*Math.sin(p.yaw);
      const distance=Math.round(Math.abs(p.x-bay.x));
      const hint=distance<6?this.driving?(this.parked?'Occupied':change+' park'):this.car?change+' enter':'Reserved parking':
        Math.abs(p.x-bay.x)>131?use+' exit to street':'Stop at the teal bay';
      const dot=clamp(Math.round((p.x+175)/14),0,20);
      t.label.textContent='B1 · West '+Array.from({length:21},(_,n)=>n===dot?'●':n===10?'P':'─').join('')+' East · '+distance+' m to P · '+hint;
      t.avatar.group.visible=!this.driving;
      if(!this.driving){
        t.avatar.group.position.set(p.x,p.y,p.z);
        t.avatar.group.rotation.set(0,p.yaw,0);
        t.avatar.update(dt,{speed:Math.abs(p.v)});
      }
    }
    const y=this.course?260+p.y:p.y;
    if(this.driving){
      this.car.group.position.set(p.x,y,p.z);
      this.car.group.rotation.set(p.pitch||0,p.yaw,p.roll||0,'YXZ');
      for(const [n,w] of this.car.wheels.entries()){
        w.mesh.rotation.x+=p.v*dt/this.car.type.wheel.r;
        if(this.course)w.pivot.position.y=.34+p.offsets[n];
      }
    }
    const reach=this.course?7:this.driving?4.7:2.3;
    const x=p.x-Math.sin(p.yaw)*reach,z=p.z-Math.cos(p.yaw)*reach;
    const cam=g.camera;
    if(this.course)cam.position.set(x,260+Math.max(courseHeight(x,z)+1.65,p.y+2.9),z);
    else cam.position.set(x,floor(x)+2.48,clamp(z,135.4,144.6));
    cam.lookAt(p.x+Math.sin(p.yaw)*2,y+1,p.z+Math.cos(p.yaw)*2);
  }
  finish(){
    const g=this.t.g;
    if(this.course){g.vehicles.remove(this.car);return}
    if(this.parked)this.parked.group.visible=false;
    const exit=this.street;
    if(this.driving){
      const v=this.car;
      v.setActive(true);
      v.group.rotation.set(0,0,0);
      v.place(exit?.x??v.x,exit?.z??v.z,exit?(exit.x<0?-1:1)*Math.PI/2:v.yaw);
      if(exit){g.vehicles.enter(v);g.player.followVehicle(0);g.cam.yaw=v.yaw}
    }else if(exit)g.player.teleport(exit.x,exit.z+6,0);
  }
}
