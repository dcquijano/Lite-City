import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {TestCourse,courseHeight} from '../src/vehicles/TestCourse.js';
import {conditionOf,restoreCondition,quotes} from '../src/vehicles/Condition.js';
import {CityLayout} from '../src/world/CityLayout.js';
import {roadRoute} from '../src/world/Navigation.js';
import {validatePatch,DistrictObjects} from '../src/world/Templates.js';
import {Economy} from '../src/economy/Economy.js';
import patch from '../src/world/lantern.json' with {type:'json'};

const storage=new Map();
globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
const {HarborStory}=await import('../src/world/Harbor.js');
const {fly,resetFlight,runwayAt}=await import('../src/world/Flight.js');
const {City}=await import('../src/world/City.js');
const {PoliceManager}=await import('../src/police/PoliceManager.js');
const {Director}=await import('../src/core/Director.js');
const {Input}=await import('../src/core/Input.js');
const {SaveSystem}=await import('../src/economy/SaveSystem.js');
const {VehicleManager}=await import('../src/vehicles/VehicleManager.js');
const layout=new CityLayout();
const noop=()=>{};

test('detail is bounded on sharp turns, and released textures must belong to the chunk',()=>{
  for(const touch of [true,false]){
    const city=Object.create(City.prototype);
    city.game={input:{touch}};
    const mesh=()=>({geometry:{dispose:noop}});
    city.chunks=Array.from({length:8},(_,i)=>({x:i*3+85,z:0,bld:mesh(),dec:mesh(),group:{}}));
    city._updateChunks({x:0,y:80,z:0},180,70,{x:36,z:0});
    assert.equal(city.chunks.filter(c=>c.dec.visible).length,touch?2:4);
    assert.ok(city.chunks.every(c=>c.group.visible));
    let count=0;
    const c=city.chunks[0];
    c.detailTextures=[{userData:{owner:c},dispose:()=>count++},{userData:{},dispose:assert.fail}];
    city._updateChunks({x:450,y:3,z:0},180,70,{x:-36,z:0});
    assert.equal(count,1);
    city._updateChunks({x:105,y:5,z:0},180,70,{x:-18,z:0});
    assert.ok(city.chunks.every(c=>c.group.visible));
  }
});

test('30 and 60 Hz sedan runs agree on curb roll, ramp flight, bridge landing and recovery',()=>{
  const run=fps=>{
    const c=new TestCourse();
    let curb=0,air=false,bridge=false;
    for(let step=0;step<12*fps;step++){
      c.advance(1/fps,1,0,false);
      if(c.z<30)curb=Math.max(curb,Math.abs(c.roll));
      if(c.z>111&&c.z<133&&!c.contacts)air=true;
      if(c.z>170&&c.z<190&&Math.abs(c.y-3)<.1)bridge=true;
      assert.ok(c.y>=courseHeight(c.x,c.z)-.4);
      assert.ok(Math.abs(c.pitch)<.38&&Math.abs(c.roll)<.28);
    }
    assert.ok(air&&bridge&&curb>.04&&c.landing>0);
    const y=c.y;
    c.reset();
    assert.equal(Math.abs(c.v),0);
    c.z=45;c.y=courseHeight(0,45);c.v=8;
    for(let i=0;i<fps;i++)c.advance(1/fps,0,0,true);
    assert.equal(Math.abs(c.v),0);
    return [y,c.z,c.pitch];
  };
  assert.deepEqual(run(30),run(60));
  const flat=new TestCourse(false);
  flat.advance(.1,1,0,false);
  assert.equal(flat.roll,0);
});

test('a paid panel repair leaves the lamp and tire condition intact on an owned parked car',()=>{
  const v={damageZones:{headL:true,front:.7},flat:1,pullSide:-1};
  quotes(v).find(q=>q.label.includes('front')).fix();
  const economy=new Economy();
  Object.assign(economy.vehicles[0],{condition:conditionOf(v),underground:true});
  assert.ok(SaveSystem.save({economy:economy.toJSON()}));
  const fresh=new Economy();
  fresh.fromJSON(SaveSystem.load().economy);
  const manager=Object.create(VehicleManager.prototype);
  manager.freeGarageSlot=()=>({x:3,z:2,yaw:0});
  manager.create=()=>({drivetrain:{fuelMax:45},body:{sleep:noop},applyDamageTint:noop,
    maxHealth:100,place:noop,setActive(active){this.active=active}});
  const car=manager.spawnOwned(fresh.vehicles[0]);
  assert.equal(car.active,false);
  assert.equal(car.damageZones.headL,true);
  assert.equal(car.damageZones.front,0);
  assert.equal(car.flat,1);
  quotes(car).find(q=>q.label.includes('headlight')).fix();
  assert.equal(car.damageZones.headL,false);
  restoreCondition(car,{flat:123,damageZones:{rear:3,headL:'true'}});
  assert.equal(car.flat,4);
  assert.equal(car.damageZones.headL,false);
  assert.equal(car.damageZones.rear,1);
});

test('fleet assets expose attachment points, silhouette, moving components and expressive shapes',()=>{
  function read(name){
    const bytes=readFileSync(new URL('../public/assets/models/'+name+'.glb',import.meta.url));
    assert.equal(bytes.toString('ascii',0,4),'glTF');
    return JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
  }
  for(const [model,parts] of Object.entries({plane:['Rotor','Gear','AileronL','Elevator'],helicopter:['Rotor','Gear','TailRotor'],jetski:['Handlebars']})){
    const data=read('bay-'+model);
    for(const name of ['Collision','Pilot','Cockpit','Detail','Silhouette',...parts])assert.ok(data.nodes.some(n=>n.name===name),name);
  }
  const names=new Set(read('pier-portraits').meshes.flatMap(m=>m.extras?.targetNames||[]));
  for(const name of ['Speak','Smile','Surprise','Blink'])assert.ok(names.has(name));
});

test('both rentals can take off, cross the bay, descend and deliver only once',()=>{
  for(const active of ['plane','heli']){
    let paid=0,highest=0;
    const t={active,body:new THREE.Group(),label:{},g:{layout,economy:{add:n=>paid+=n}}};
    resetFlight(t);
    const p=t.body.position;
    for(let i=0;i<60*38;i++){
      fly(t,1/60,p.x>-314?1:0,0,p.x>200?1:p.x>-276?0:-1);
      highest=Math.max(highest,p.y);
    }
    assert.ok(highest>55);
    assert.equal(runwayAt(p.x,p.z),'bay');
    assert.equal(paid,420);
    resetFlight(t);
    assert.equal(runwayAt(p.x,p.z),'city');
    assert.equal(t.speed,0);
  }
});

test('empty street, obstructed hearing, delayed eyewitness and shrinking search are different',()=>{
  let sight=false;
  const police=Object.create(PoliceManager.prototype);
  police.game={state:'playing',time:7,traffic:{pool:[]},peds:{pool:[]},player:{inVehicle:{color:0x44,type:{name:'Sedan'}}},
    physics:{lineOfSight:()=>sight},economy:{stats:{crimes:0}}};
  police.cars=[];police.cops=[];
  police.reportCrime('carjack',0,0);
  assert.ok(!police.pendingReport);
  police.game.peds.pool.push({x:10,z:0,active:true});
  assert.ok(!police.observation('any',0,0,'carjack'));
  assert.equal(police.observation('any',0,0,'gunfire').seen,false);
  sight=true;
  police.reportCrime('carjack',0,0);
  police.game.player.inVehicle=null;
  assert.match(police.pendingReport.description,/Sedan/);
  assert.equal(police.pendingReport.at,8.6);
  police.wanted=4;police.evadeT=1;
  const radius=police.searchRadius;
  police.evadeT=25;
  assert.ok(police.searchRadius<radius);
});

test('rescue routes survive independent save slots, failure recovery and opposite-route replays',()=>{
  const results=[];
  for(const [slot,route] of [[1,'boat'],[2,'bus']]){
    const story=new HarborStory();
    story.resolve('failed');
    const failure=story.notice;
    story.resolve(route);
    story.job=route;
    assert.notEqual(story.notice,failure);
    assert.ok(SaveSystem.save({economy:new Economy().toJSON(),harbor:story},slot));
    const restored=new HarborStory(SaveSystem.load(slot).harbor);
    restored.resolve(route==='bus'?'boat':'bus');
    assert.equal(restored.result,route);
    results.push([restored.coffee,restored.notice,restored.destination]);
    assert.ok(restored.collect(restored.destination)>0);
    assert.equal(restored.collect(restored.destination),0);
  }
  for(let i=0;i<3;i++)assert.notEqual(results[0][i],results[1][i]);
});

test('district rejects conflicts and unloads templates, colliders and labels on reload',()=>{
  const previous=globalThis.document;
  globalThis.document={createElement:()=>({getContext:()=>({fillRect:noop,fillText:noop})})};
  try{
    const scene=new THREE.Scene(),colliders=new Set();
    const district=new DistrictObjects({layout,scene,excursions:{box:noop},physics:{
      addStaticBoxR(){const c={};colliders.add(c);return c},removeStaticBox:c=>colliders.delete(c)}});
    assert.deepEqual(district.load(patch),[]);
    const stops=patch.filter(p=>p.type==='stop').map(p=>({...p}));
    stops[0].label='New name';
    assert.deepEqual(district.load(stops),[]);
    assert.notEqual(district.instances[1].label,'New name');
    assert.equal(scene.children.length,2);
    assert.equal(colliders.size,2);
    assert.ok(district.load([stops[0],{...stops[0],id:'other'}]).length);
    assert.equal(scene.children.length,2);
    assert.ok(validatePatch([{...stops[0],type:'missing'}],layout).length);
    assert.ok(validatePatch([{...stops[0],x:-280,z:340}],layout).length);
    district.clear();
    assert.equal(scene.children.length+colliders.size,0);
  }finally{globalThis.document=previous}
});

test('route crosses the dry bridge and climbs to the lookout without a break in the deck',()=>{
  const path=roadRoute(0,210,{x:-270,z:410});
  assert.ok(path.some(p=>p.x===-280&&p.z===210));
  assert.ok(path.some(p=>p.x===-280&&p.z===393));
  for(let z=217;z<=407;z++){
    assert.equal(layout.waterDepthAt(-280,z),0);
    assert.ok(Math.abs(layout.groundY(-280,z)-layout.groundY(-280,z-1))<.3);
  }
  assert.equal(layout.districtAt(-280,400).name,'Lantern Hill');
  assert.ok(layout.waterDepthAt(-260,300)>0);
});

test('controller releases throttle on disconnect and emits each press once',()=>{
  const saved=Object.getOwnPropertyDescriptor(globalThis,'navigator'),doc=globalThis.document;
  try{
    const pad={mapping:'standard',buttons:Array.from({length:16},(_,i)=>({pressed:i===7})),axes:[0,0,0,0]};
    const input=Object.create(Input.prototype),events=[];
    Object.assign(input,{enabled:true,gameplayContext:()=>true,virtualAction:(a,d)=>events.push([a,d]),addLook:noop});
    let pads=[pad];
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{getGamepads:()=>pads}});
    globalThis.document={hidden:false};
    input.pollController(.02,true);input.pollController(.02,true);
    pads=[];input.pollController(.02,true);
    assert.deepEqual(events,[['forward',true],['forward',false]]);
  }finally{
    if(saved)Object.defineProperty(globalThis,'navigator',saved);else delete globalThis.navigator;
    globalThis.document=doc;
  }
});

test('rolling replay honors the shorter mobile budget and never steps gameplay',()=>{
  const group=new THREE.Group();
  const g={state:'playing',renderer:{},input:{touch:true},player:{model:{group,bones:[]}},peds:{pool:[]},
    vehicles:{list:[]},excursions:{},mission:{},fx:{max:0},env:{rain:{},skyMat:{uniforms:new Proxy({},{get:()=>({value:new THREE.Color()})})}},
    scene:{fog:{color:new THREE.Color()}},step:assert.fail,saveGame:assert.fail};
  const director=new Director(g);
  for(let i=0;i<500;i++){
    g.time=i/8;group.position.x=i;director.record();
  }
  assert.ok(director.frames.length<=49&&director.frames.length>1);
  assert.ok(director.bytes<=1.5*1048576);
  assert.equal(director.frames.at(-1).position.x,499);
  director.reset();
  assert.equal(director.bytes,0);
});
