import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RUNWAY } from './CityLayout.js';
import { bindingLabel } from '../core/Input.js';
import { settings } from '../core/Settings.js';

const models=new Map(),lampMaterials=new WeakMap();
export function preloadFleet(){
  const loader=new GLTFLoader();
  for(const [id,file] of Object.entries({heli:'bay-helicopter',plane:'bay-plane',ski:'bay-jetski',portrait:'pier-portraits'})){
    loader.loadAsync('assets/models/'+file+'.glb').then(asset=>models.set(id,asset.scene))
      .catch(e=>console.warn('Using simple model for '+id,e.message));
  }
}
export const fleetReady=id=>models.has(id);
export function fleetModel(id){
  const model=models.get(id)?.clone(true);
  if(!model)return null;
  const collision=model.getObjectByName('Collision');
  if(collision)collision.visible=false;
  const low=model.getObjectByName('Silhouette');
  if(low)low.visible=false;
  model.traverse(o=>{
    if(o.material&&/^(Beacon|Nose_light)/.test(o.name)){
      if(!lampMaterials.has(o.material)){
        const lamp=o.material.clone();
        lamp.emissive.copy(lamp.color);lamp.emissiveIntensity=1.8;
        lampMaterials.set(o.material,lamp);
      }
      o.material=lampMaterials.get(o.material);
    }
  });
  return model;
}
export const field={x:-380,z:-546,label:'North Breakwater · Cargo',icon:'✈',color:'#ffbf45'};
export const origin={x:340,z:RUNWAY.z,label:'Pacific Airfield',icon:'✈',color:'#ffbf45'};
export function resetFlight(t){
  t.body.position.set(origin.x,t.active==='plane'?.34:.27,origin.z);
  t.yaw=Math.atan2(field.x-origin.x,field.z-origin.z);
  t.speed=t.vertical=0;
  t.body.rotation.set(0,t.yaw,0);
}
export function runwayAt(x,z){
  if(x>RUNWAY.x0 && x<RUNWAY.x1 && Math.abs(z-RUNWAY.z)<RUNWAY.halfWidth)return 'city';
  if(Math.abs(x-field.x)<110 && Math.abs(z-field.z)<13)return 'bay';
  return null;
}

export function buildAirstrip(trip){
  const root=new THREE.Group();
  root.position.set(field.x,0,field.z);
  trip.g.scene.add(root);
  trip.box(root,0,.065,0,220,.12,26,0x424b55);
  for(let i=-100;i<=100;i+=20){
    trip.box(root,i,.14,0,9,.02,.42,0xffefcd);
    for(const s of [-1,1])trip.box(root,i,.25,s*12,.45,.29,.45,0xffba22);
  }
  for(const x of [-90,90])for(let i=-4;i<=4;i++)trip.box(root,x,.14,i*2,9,.03,.71,0xffefd3);
  for(const site of [origin,field]){
    const pad=new THREE.Group();
    pad.position.set(site.x+30,.16,site.z+8);
    trip.g.scene.add(pad);
    trip.box(pad,0,0,0,8,.04,8,0x256666);
    for(const x of [-2,2])trip.box(pad,x,.04,0,.7,.05,5,0xffefcf);
    trip.box(pad,0,.04,0,4,.05,.7,0xffefcf);
  }
}

// Vertical velocity changes continuously. Outside designated landing zones,
// obstruction avoidance slows forward travel instead of moving the craft up instantly.
export function fly(t,dt,throttle,turn,lift){
  const p=t.body.position, plane=t.active==='plane',assist=settings.get('flightAssist')!==false;
  const airborne=p.y>1.1;
  const speedGoal=plane && airborne ? (throttle>0?60:throttle<0?12:32) : throttle*(plane?55:32);
  t.speed=THREE.MathUtils.damp(t.speed,speedGoal,plane?1.2:2,dt);
  t.yaw+=turn*dt*(plane ? .78 : 1.17);
  const stall=plane&&airborne&&t.speed<16;
  const dx=Math.sin(t.yaw),dz=Math.cos(t.yaw);
  const x=p.x+dx*t.speed*dt,z=p.z+dz*t.speed*dt;
  const strip=runwayAt(x,z);
  const departing=runwayAt(p.x,p.z)&&!strip;
  let target=lift*(plane?22:21);
  if(plane && t.speed<16)target=stall?-5:0;
  const clearance=plane?.28:.21;
  let floor=strip ? clearance+(strip==='bay'?.13:.06) : Math.max(2.4,(t.g.layout.groundY?.(x,z)||0)+2);
  if(x< -218&&x> -330&&z>=325&&z<=417)floor=Math.max(floor,31);
  let warning='';
  for(const b of t.g.layout.buildings){
    const gap=Math.max(Math.abs(x-b.x)-b.w/2,Math.abs(z-b.z)-b.d/2);
    if(gap>95)continue;
    const top=(b.y0||0)+b.h+7;
    if(gap<6)floor=Math.max(floor,top);
    if(assist && gap<80 && p.y<top && (b.x-x)*dx+(b.z-z)*dz>0 && airborne){
      target=Math.max(target,Math.min(23,top-p.y));
      warning='Terrain';
    }
  }
  if(Math.abs(x)>681||z>467||z< -690||p.y<floor-.2){
    t.speed=0;warning='Climb or turn';
    if(assist && (airborne || departing && lift>0))target=21;
    if(plane && airborne)t.speed=18;
  }else {p.x=x;p.z=z;}
  t.vertical=THREE.MathUtils.damp(t.vertical||0,target,4,dt);
  p.y=THREE.MathUtils.clamp(p.y+t.vertical*dt,Math.min(p.y,floor),174);
  if(p.y<floor+.08 && strip){
    t.vertical=Math.max(0,t.vertical);
    p.y=Math.max(p.y,floor);
    if(strip==='bay' && Math.abs(t.speed)<3 && !t.delivered){
      t.delivered=true;
      t.g.economy.add(420,'air freight');
      t.g.saveGame?.(true);
    }
  }
  const bearing=Math.atan2(field.x-x,field.z-z)-t.yaw;
  const range=Math.round(Math.hypot(field.x-x,field.z-z));
  const angle=Math.round(Math.atan2(Math.sin(bearing),Math.cos(bearing))*180/Math.PI);
  const cue=Math.abs(angle)<7?'Ahead':Math.abs(angle)+'° '+(angle>0?'left':'right');
  const message=stall?'STALL · Accelerate':warning|| (strip==='bay'?'Descend & brake · Rise to go around':plane&&!airborne?'Accelerate & rise':'Rise / dive');
  t.label.textContent=(t.delivered?'Cargo delivered +$420':'Cargo · '+range+' m '+cue)+' · Alt '+Math.round(p.y)+' m · '+message+' · '+(t.g.input?.touch?'USE':bindingLabel('interact'))+' return · '+(t.g.input?.touch?'RESET':bindingLabel('reload'))+' recover';
  t.body.rotation.z=THREE.MathUtils.damp(t.body.rotation.z,-turn*.21,5,dt);
  t.body.rotation.x=-t.vertical*.009;
  if(t.rotor)t.rotor.rotation[plane?'z':'y']+=dt*32;
  const m=t.model;
  if(m){
    const gear=m.getObjectByName('Gear');
    if(gear&&plane)gear.position.y=.46+THREE.MathUtils.clamp((p.y-2)*.08,0,.64);
    for(const [name,axis,value] of [['TailRotor','x',t.elapsed*42],['AileronL','x',turn*.4],['AileronR','x',-turn*.4],['Elevator','x',lift*.26]]){
      const part=m.getObjectByName(name);if(part)part.rotation[axis]=value;
    }
  }
}

// Shared assets stay loaded. Unoccupied aircraft can be seen from the road or the air.
export function showApron(trip){
  const g=trip.g;
  const apron=trip.apron??=new Map();
  for(const [id,x] of [['heli',origin.x+30],['plane',origin.x-16]]){
    let parked=apron.get(id);
    if(!parked){
      parked=fleetModel(id);
      if(!parked)continue;
      parked.position.set(x,id==='heli'?.39:.34,origin.z+(id==='heli'?8:-10));
      parked.rotation.y=-Math.PI/2;
      apron.set(id,parked);
      g.scene.add(parked);
    }
    const distance=parked.position.distanceTo(g.camera.position);
    parked.visible=trip.active!==id&&distance<260;
    if(parked.visible)applyFleetDetail(parked,distance<75);
  }
}

export function applyFleetDetail(model,near){
  if(!model)return;
  model.getObjectByName('Detail').visible=near;
  model.getObjectByName('Silhouette').visible=!near;
}
