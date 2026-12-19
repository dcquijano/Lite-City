import * as THREE from 'three';
import { CharacterModel } from '../player/CharacterModel.js';
import { bindingLabel } from '../core/Input.js';
import { RUNWAY } from './CityLayout.js';

export const venues = {house:['Sunset house',1200],mall:['Pier market',4500],cafe:['Marina café',2200]};
export const rentals = {boat:'Speedboat',ski:'Jet ski',plane:'Seaplane',heli:'Helicopter',garage:'Underground parking & tunnel'};
const clamp=THREE.MathUtils.clamp;
const cream=0xfff1cf,blue=0x285468,teal=0x22aeac,red=0xe35039,gold=0xf6b849;
export class Excursions {
  constructor(g){
    this.g=g;
    this.owned=new Set();
    this.entrances={};
    for(const b of g.layout.buildings){
      const home=b.kind==='house';
      if(!home && !(b.y0===0 && b.storefront && b.w>=11))continue;
      const id=home?'house':b.w>=22?'mall':'cafe';
      const x=b.x+(home?b.w*.18:0),z=b.z+b.d/2+1.7;
      if(g.layout.insideBuilding(x,z,.65)||g.layout.inWater(x,z))continue;
      const old=this.entrances[id];
      if(!old||Math.hypot(x,z-180)<Math.hypot(old.x,old.z-180))
        this.entrances[id]={x,z,id,key:'venue',label:'Enter '+venues[id][0]};
    }
    this.towers=g.layout.buildings.filter(b=>b.h>73);
    this.boxGeo=new THREE.BoxGeometry();
    this.palette=new Map();
    this.root=new THREE.Group();
    this.avatar=new CharacterModel(g.assets);
    this.label=document.createElement('div');
    this.label.style.cssText='position:fixed;top:8%;left:50%;transform:translateX(-50%);padding:10px 18px;border-radius:12px;background:#102335ed;color:white;pointer-events:none;text-align:center;font:600 14px system-ui;z-index:5';
  }
  nearby(p){
    for(const spot of Object.values(this.entrances))
      if(Math.hypot(spot.x-p.x,spot.z-p.z)<3.1)return spot;
  }
  reset(owned){
    this.exit();
    this.owned=new Set(Object.keys(venues).filter(k=>Array.isArray(owned)&&owned.includes(k)));
  }
  buy(id){
    if(!venues[id]||this.owned.has(id)||!this.g.economy.spend(venues[id][1]))return;
    this.owned.add(id);
    this.g.saveGame(true);
  }
  box(parent,x,y,z,w,h,d,color){
    if(!this.palette.has(color))this.palette.set(color,new THREE.MeshStandardMaterial({color}));
    const mesh=new THREE.Mesh(this.boxGeo,this.palette.get(color));
    mesh.scale.set(w,h,d);
    mesh.position.set(x,y,z);
    parent.add(mesh);
    return mesh;
  }
  interior(id){
    const garage=id==='garage', end=garage?125:9;
    const box=(...args)=>this.box(this.root,...args);
    box(0,-.15,(end-9)/2,20,.3,end+9,garage?0x576979:0xcfac85);
    box(0,2,end,20,4,.3,cream);
    for(const side of [-1,1]){
      box(side*10,2,0,.3,4,18,cream);
      for(let z=-6;z<9;z+=5){
        const x=side*6;
        if(garage){
          box(x,.02,z,7,.04,.13,cream);
          box(side*9,2,z,.6,4,.6,gold);
        }else if(id==='mall'){
          box(x,1,z,3,2,.4,blue);
          for(let i=0;i<3;i++){
            box(x,.25+i*.72,z,3,.09,1.2,cream);
            for(let j=-1;j<2;j++)box(x+j,.5+i*.72,z-.3,.56,.44,.4,[teal,gold,red][(j+i+1)%3]);
          }
        }else if(id==='cafe'){
          box(x,.78,z,2,.12,1.3,cream);
          box(x,.4,z,.3,.8,.3,blue);
          for(const s of [-1,1])box(x,.28,z+s*1.2,1,.56,.6,red);
          box(x,.99,z,.2,.35,.2,teal);
        }else{
          box(x,.3,z,3,.6,1.6,teal);
          box(x,.79,z+.66,3,.57,.3,blue);
          box(x+.8,.8,z,.58,.48,.35,gold);
        }
      }
      if(garage){
        box(side*7,2,9,6,4,.3,blue);
        box(side*4,2,67,.25,4,116,blue);
        box(side*3.9,1,67,.15,.22,116,gold);
      }
    }
    if(garage){
      box(0,4.2,67,8,.3,116,0x263846);
      for(let z=12;z<125;z+=6){
        box(0,.02,z,.12,.04,3,cream);
        box(0,3.99,z,3,.1,.35,cream);
      }
    }else{
      box(0,.015,1,5,.03,9,red);
      box(0,2,8.78,5,2.4,.15,blue);
      box(0,2,8.67,.1,2.4,.12,cream);
    }
  }
  craft(id){
    const box=(...args)=>this.box(this.body,...args);
    const jet=id==='ski',heli=id==='heli';
    if(this.air){
      box(0,.9,0,1.95,1.7,4,cream);
      box(0,1.22,1.52,1.9,1.06,1.5,blue);
      box(0,1,-3,.45,.55,4.5,red);
      box(0,1.6,-5,.25,1.6,1.2,red);
      box(0,1,-4.6,3,.13,.8,cream);
      this.rotor=new THREE.Group();
      this.body.add(this.rotor);
      this.rotor.position.set(0,heli?2.17:1,heli?0:2.45);
      this.box(this.rotor,0,0,0,heli?11:2.9,.09,.19,blue);
      if(!heli)box(0,1.74,0,12,.21,1.7,gold);
      for(const s of [-1,1])box(s*.87,-.1,0,.27,.26,4,blue);
    }else if(id==='garage'){
      box(0,.65,0,1.95,.82,4.2,red);
      box(0,1.32,-.25,1.67,.63,2.2,blue);
      for(const s of [-1,1]){
        box(.68*s,.7,-2.12,.45,.2,.1,gold);
        for(const z of [-1.3,1.3])box(.93*s,.37,z,.32,.74,.7,0x182230);
      }
    }else{
      box(0,.1,0,jet?1:2.2,.55,jet?2.6:5,jet?gold:teal);
      box(0,.52,jet?.6:1.55,jet?.8:2,.48,jet?.8:1.7,cream);
      box(0,.92,jet?.46:.87,jet?.72:1.93,.4,.15,blue).rotation.x=-.32;
      box(0,.45,-.44,jet?.51:1.8,.3,1.15,blue);
      this.body.add(this.avatar.group);
      this.avatar.group.position.set(0,.17,-.4);
      this.avatar.group.rotation.y=0;
    }
  }
  start(id){
    const g=this.g;
    if(this.active||!g.life.canTravel)return;
    g.life.park();
    this.active=id;
    this.room=!!venues[id];
    this.air=id==='plane'||id==='heli';
    this.indoor=this.room||id==='garage';
    this.speed=this.yaw=this.elapsed=0;
    this.rotor=null;
    this.avatar.setOutfit(g.player.model.outfit);
    this.body=this.room?this.avatar.group:new THREE.Group();
    this.root.add(this.body);
    g.scene.add(this.root);
    this.root.position.y=this.indoor?220:0;
    this.body.position.set(0,this.air ? .35 : 0,this.air?RUNWAY.z:this.indoor?-4:340);
    if(this.air)this.yaw=Math.PI/2;
    if(this.indoor)this.interior(id);
    if(!this.room)this.craft(id);
    if(g.state==='paused')g.resume();
    g.player.setVisible(false);
    g.hud.hide();
    document.body.append(this.label);
    this.label.textContent=(venues[id]?.[0]||rentals[id])+(id==='plane'?' · Accelerate before takeoff':' · Move / steer')+(this.air?' · Jump to climb · Crouch to descend':'')+' · '+(g.input.touch?'USE':bindingLabel('interact'))+' to return';
  }
  update(dt){
    const g=this.g,id=this.active,p=this.body.position;
    const key=k=>Number(g.input.isActionDown(k));
    const throttle=key('forward')-key('back'),turn=key('left')-key('right');
    this.elapsed+=dt;
    if(this.room){
      p.x=clamp(p.x+turn*dt*4,-3.8,3.8);
      p.z=clamp(p.z+throttle*dt*4,-6,7);
      if(turn||throttle)this.body.rotation.y=Math.atan2(turn,throttle);
      this.avatar.update(dt,{speed:Math.hypot(turn,throttle)*3});
    }else{
      const max={plane:60,heli:34,boat:23,ski:31,garage:16}[id];
      const cruise=id==='plane'&&p.y>2;
      this.speed=THREE.MathUtils.damp(this.speed,cruise?Math.max(18,throttle*max):throttle*max*(throttle<0 ? .38 : 1),2,dt);
      this.yaw+=turn*dt*(this.air ? .94 : 1.65);
      const x=p.x+Math.sin(this.yaw)*this.speed*dt,z=p.z+Math.cos(this.yaw)*this.speed*dt;
      if(this.air){
        const high=p.y>=82;
        p.x=clamp(x,high?-680:RUNWAY.x0,high?680:RUNWAY.x1);
        p.z=clamp(z,high?-680:RUNWAY.z-10,high?460:RUNWAY.z+10);
        const runway=Math.abs(p.z-RUNWAY.z)<=10&&p.x>=RUNWAY.x0&&p.x<=RUNWAY.x1;
        const lift=id==='plane'&&Math.abs(this.speed)<13?0:key('jump');
        let floor=runway ? .35 : 82;
        for(const b of this.towers){
          const gap=Math.hypot(Math.max(0,Math.abs(p.x-b.x)-b.w/2),Math.max(0,Math.abs(p.z-b.z)-b.d/2));
          floor=Math.max(floor,b.h+12-Math.max(0,gap-10)*.68);
        }
        p.y=clamp(p.y+(lift-key('crouch'))*22*dt,floor,160);
        this.rotor.rotation[id==='heli'?'y':'z']+=dt*32;
        this.body.rotation.z=-turn*.17;
      }else if(id==='garage'){
        p.z=clamp(z,-6,121);
        const edge=p.z>6?1.65:7;
        p.x=clamp(x,-edge,edge);
      }else{
        if(Math.abs(x)<680&&z<465&&g.layout.waterDepthAt(x,z)>1){p.x=x;p.z=z;}
        p.y=.1*Math.sin(this.elapsed*3);
        this.avatar.update(dt,{drive:true});
        if(Math.abs(this.speed)>4&&Math.floor(this.elapsed*8)!==Math.floor((this.elapsed-dt)*8))
          g.fx.waterSplash(p.x,.12,p.z,1);
        g.fx.update(dt,g.camera,g.renderer);
      }
      this.body.rotation.y=this.yaw;
    }
    const camera=g.camera,reach=this.air?14:this.room?5:7;
    camera.position.set(p.x-reach*Math.sin(this.yaw),p.y+this.root.position.y+(this.air?5:id==='garage'?2.6:3.6),p.z-reach*Math.cos(this.yaw));
    camera.lookAt(p.x,p.y+this.root.position.y+1,p.z);
    camera.updateMatrixWorld();
    if(!this.indoor){
      g.city.update(dt,camera.position,g.time+this.elapsed);
      g.env.update(dt,camera,p);
    }
  }
  exit(){
    if(!this.active)return;
    this.avatar.group.removeFromParent();
    this.root.removeFromParent();
    this.root.clear();
    this.label.remove();
    this.active=null;
    this.g.player.setVisible(true);
    this.g.hud.show();
    this.g.cam.snap=true;
  }
}
