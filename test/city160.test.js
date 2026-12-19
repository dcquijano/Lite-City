import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CityLayout } from '../src/world/CityLayout.js';
import { Neighborhood } from '../src/social/Neighborhood.js';
import { COAST_STOPS } from '../src/world/Transit.js';
globalThis.localStorage={getItem:()=>null,setItem(){}};
const {Excursions,venues,rentals}=await import('../src/world/Excursions.js');
const {Services}=await import('../src/ai/Services.js');
const {EmergencyManager}=await import('../src/ai/EmergencyManager.js');
const noop=()=>{};
const layout=new CityLayout();
function fixture(){
  const scene=new THREE.Scene();
  const game={scene,layout,camera:new THREE.PerspectiveCamera(),assets:{mat:{vertex:new THREE.MeshBasicMaterial()}},
    peds:{pool:[]},vehicles:{list:[]},time:0,env:{update:noop},city:{update:noop},
    player:{x:0,z:0,alive:true,model:{outfit:{}},setVisible:noop},cam:{},life:{canTravel:true,park:noop},
    input:{touch:true,isActionDown:k=>k==='forward'||k==='jump'},hud:{hide:noop,show:noop,toast:noop,subtitle:noop},
    economy:{cash:1500,spend(n){if(n>this.cash)return false;this.cash-=n;return true},add(n){this.cash+=n}},
    fx:{update:noop,waterSplash:noop,smoke:noop,fire:noop},resume:noop,saveGame:noop};
  return game;
}

test('ten simulated hours of city activity keep the cast bounded and release passengers',()=>{
  const g=fixture(),city=new Neighborhood(g);
  assert.ok(city.doors.length);
  const bus={...COAST_STOPS[0],active:true,typeId:'bus',speed:0,yaw:Math.PI/2,tilt:new THREE.Group()};
  Object.assign(g.player,COAST_STOPS[0]);
  g.vehicles.list.push(bus);
  for(let i=0;i<40;i++)city.update(.05);
  assert.equal(bus.tilt.children.length,1);
  Object.assign(bus,COAST_STOPS[1]);
  Object.assign(g.player,COAST_STOPS[1]);
  for(let i=0;i<40;i++)city.update(.05);
  assert.equal(bus.tilt.children.length,0);
  for(let i=0;i<36000;i++){
    g.time++;
    g.env.rainF=i%2;
    city.update(1);
  }
  city.reset();
  assert.equal(g.scene.children.length,4);
  assert.ok(city.cast.every(a=>!a.group.visible));
});

test('repeated trips release scene nodes and property purchases are idempotent',()=>{
  globalThis.document={createElement:()=>({style:{},remove:noop}),body:{append:noop}};
  const g=fixture(),trips=new Excursions(g);
  for(const id of Object.keys(venues))assert.equal(trips.nearby(trips.entrances[id]).id,id);
  trips.buy('house');
  trips.buy('house');
  assert.equal(g.economy.cash,300);
  trips.reset([...trips.owned,'unknown']);
  assert.deepEqual([...trips.owned],['house']);
  for(let i=0;i<20;i++)for(const key of Object.keys({...venues,...rentals})){
    trips.start(key);
    for(let j=0;j<120;j++)trips.update(.05);
    assert.ok(g.camera.position.toArray().every(Number.isFinite));
    if(trips.air)assert.ok(trips.body.position.y>80);
    if(key==='boat')assert.ok(trips.body.position.z>340);
    trips.exit();
    assert.equal(g.scene.children.length,0);
    assert.equal(trips.root.children.length,0);
  }
  assert.ok(trips.palette.size<=12);
});

test('emergency jobs pay once and remove incident objects even on cancellation',()=>{
  const g=fixture(),services=new Services(g);
  Object.assign(g.vehicles,{
    create(){const v={active:true,speed:0,setKinematic:noop,place(x,z){Object.assign(this,{x,z})}};this.list.push(v);return v},
    remove(v){this.list.splice(this.list.indexOf(v),1)},enter(v){g.player.inVehicle=v}
  });
  g.player.followVehicle=noop;
  for(const type of ['ambulance','firetruck','ambulance']){
    services.start(type);
    const {v,target}=services.job;
    v.place(target.x-8,target.z);
    if(g.economy.cash===2200)g.player.inVehicle=null;
    for(let i=0;i<100;i++)services.update(.05);
    assert.equal(services.job,null);
    assert.equal(g.scene.children.length,0);
    assert.equal(g.vehicles.list.length,1);
  }
  assert.equal(g.economy.cash,2200);
});

test('a fire crew arrives before a tow truck retires a wreck',()=>{
  const g=fixture(),services=new Services(g);
  g.police={cops:[]};
  const wreck={x:0,z:0,yaw:0,active:true,wrecked:true,wreckTimer:30,
    type:{size:[2,4]},distTo:(x,z)=>Math.hypot(x,z)};
  g.vehicles.list.push(wreck);
  g.player.x=15;
  const arrivals=[];
  Object.assign(g.vehicles,{
    create(id){
      arrivals.push(id);
      const v={active:true,speed:0,type:{size:[2.3,5.86]},setKinematic:noop,
        place(x,z,yaw){Object.assign(this,{x,z,yaw})},
        kinematicStep(dt){this.x+=Math.sin(this.yaw)*this.speed*dt;this.z+=Math.cos(this.yaw)*this.speed*dt}};
      this.list.push(v);
      return v;
    },
    remove(v){this.list.splice(this.list.indexOf(v),1)},
    retire(v){assert.ok(v.extinguished);this.remove(v)}
  });
  for(let i=0;i<900;i++){
    services.fixedStep(.05);
    services.update(.05);
  }
  assert.deepEqual(arrivals,['firetruck','towtruck']);
  assert.equal(g.vehicles.list.length,0);
  assert.equal(g.scene.children.length,0);
});

test('interrupted stretcher transport detaches equipment and releases the patient',()=>{
  const g=fixture(),ems=new EmergencyManager(g);
  const p=ems.patient={x:1,z:2,awaitingMedic:true,model:{group:new THREE.Group()}};
  ems.medic={destroy:noop};
  ems.treat();
  assert.equal(ems.phase,'carry');
  assert.equal(p.model.group.children.length,1);
  ems.reset();
  assert.equal(p.model.group.children.length,0);
  assert.ok(!p.awaitingMedic&&!p.onStretcher);
});
