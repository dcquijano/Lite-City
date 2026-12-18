import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CityLayout } from '../src/world/CityLayout.js';
import { makeRng } from '../src/utils/math.js';
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { TrafficManager } = await import('../src/ai/TrafficManager.js');
const { PhysicsWorld, RAPIER } = await import('../src/physics/PhysicsWorld.js');
await RAPIER.init();
const { settings } = await import('../src/core/Settings.js');
const { ThirdPersonCamera } = await import('../src/player/ThirdPersonCamera.js');
const { HARBOR } = await import('../src/world/HarborStart.js');
const layout = new CityLayout();
function testStreet(t, quality) {
  const random = Math.random;
  Math.random = makeRng(1406);
  settings.applyPreset(quality);
  settings.set('trafficDensity',1);
  const game = {
    layout, state:'playing', player:{alive:true}, vehicles:{list:[]}, peds:{pool:[]},
    camera:new THREE.PerspectiveCamera(62,16/9,.3,700), physics:new PhysicsWorld(), scene:new THREE.Scene(),
    assets:{mat:{},geo:{},makeBodyMaterial:()=>new THREE.MeshStandardMaterial()},
    env:{rainF:0,wetF:0,fogF:0,stormF:0}, worldTime:0,
  };
  game.cam = new ThirdPersonCamera(game, game.camera);
  const traffic = new TrafficManager(game);
  traffic.init();
  t.after(() => {
    Math.random = random;
    for (const v of traffic.pool) v.dispose();
    game.physics.world.free();
  });

  function drive(x,z,yaw,speed=0){
    const car = {x,z,yaw,speed,yawRate:0,latSpeed:0,type:{size:[1.8,4.5],maxSpeed:45}};
    Object.assign(game.player,{x,z,yaw,inVehicle:car});
    game.cam.snap=true;
    game.cam.update(.05);
    game.camera.updateMatrixWorld();
  }
  // Count cars in the actual driving camera, excluding those behind buildings.
  function inSight(range){
    const {x,z}=game.player;
    return traffic.pool.filter(v=>{
      if(!v.active|| !traffic.isAiDriven(v))return false;
      const dx=v.x-x, dz=v.z-z, distance=Math.hypot(dx,dz);
      if(distance>range)return false;
      const point=new THREE.Vector3(v.x,1,v.z).project(game.camera);
      if(Math.abs(point.x)>.97||Math.abs(point.y)>.95||Math.abs(point.z)>1)return false;
      for(let k=1;k<distance;k+=1.5){
        if(layout.insideBuilding(x+dx*k/distance,z+dz*k/distance))return false;
      }
      return true;
    }).length;
  }
  return {traffic,game,drive,inSight};
}

for (const [quality, target] of [['low',20], ['medium',28], ['high',34]]) {
  test(quality + ' traffic starts in both lanes with nearby vehicles visible at the harbor', t => {
    const { game, traffic, drive, inSight } = testStreet(t,quality);
    drive(HARBOR.x, HARBOR.z, HARBOR.yaw);
    game.cam.yaw = 0; // camera has not snapped to the starting car yet
    for (let i = 0; i < 8; i++) {
      for (const v of traffic.pool) if (v.active) traffic.recycle(v);
      traffic.populate(true);
      const cars = traffic.pool.filter(v => v.active);
      assert.equal(cars.length, target);
      assert.ok(inSight(78) >= 3);
      assert.ok(inSight(145) >= 5);
      assert.ok(cars.some(v => v.aiData.d === 0) && cars.some(v => v.aiData.d === 2));
      for (const v of cars) {
        assert.ok(traffic.isAiDriven(v) && v.speed > 0);
        assert.ok(layout.onRoad(v.x, v.z));
        assert.ok(Math.hypot(v.x - HARBOR.x, v.z - HARBOR.z) >= 17);
        assert.ok(cars.every(o => o === v || v.distTo(o.x, o.z) > o.type.size[0] / 2));
      }
    }
  });
}

test('traffic keeps up through town and repopulates after fast travel', t => {
  const { game, traffic, drive, inSight } = testStreet(t,'medium');
  drive(0,-340,0,22);
  traffic.populate(true);
  let visible = 0;
  for (let i = 0; i < 400; i++) {
    drive(0,-340 + i*1.1,0,22);
    game.worldTime += .05;
    game.physics.update(.05, dt => traffic.fixedStep(dt));
    traffic.update(.05);
    visible += inSight(75);
  }
  assert.ok(visible / 400 >= 3);
  drive(HARBOR.x, HARBOR.z, HARBOR.yaw);
  traffic.update(.016);
  assert.equal(traffic.pool.filter(v => v.active).length, 28);
  assert.ok(inSight(78) >= 3);
});

test('density changes preserve player and commandeered vehicles', t => {
  const { traffic, drive } = testStreet(t,'high');
  drive(0,-340,0);
  assert.ok(traffic.pool.length < 68);
  settings.set('trafficDensity', 2);
  traffic.populate(true);
  const ai = () => traffic.pool.filter(v => v.active && traffic.isAiDriven(v));
  assert.equal(ai().length, 68);
  const [player, cop] = ai();
  Object.assign(player, { driver:'player', stolen:true, aiData:null });
  Object.assign(cop, { driver:'cop', role:'police', stolen:true, aiData:null });
  traffic.populate();
  assert.equal(ai().length, 68);
  settings.set('trafficDensity', 0);
  drive(0,180,0);
  traffic.update(.016);
  assert.equal(ai().length, 0);
  assert.ok(player.active && cop.active);
  assert.equal(player.driver, 'player');
  assert.equal(cop.driver, 'cop');
});

test('leave space for people and queues while passing parked cars at the curb', t => {
  const { game, traffic, drive } = testStreet(t,'low');
  drive(0,0,0);
  traffic.populate(true);
  const [v, parked] = traffic.pool.filter(o => o.active && o.typeId === 'sedan');
  assert.ok(v && parked);
  const slot = { x:30, z:3.5, d:0 };
  for (const other of traffic.pool) if (other !== v && other !== parked) other.setActive(false);
  parked.setKinematic(false);
  parked.driver = null;
  parked.place(40, 3.5, Math.PI/2);
  v.setActive(false);
  assert.equal(traffic.laneFree(v, slot), false);
  parked.place(30, 5.9, Math.PI/2);
  game.peds.pool.push({x:32,z:3.5,active:true,alive:true});
  assert.equal(traffic.laneFree(v, slot), false);
  game.peds.pool.length = 0;
  assert.equal(traffic.laneFree(v, slot), true);
  traffic.spawn(v, {...slot, node:layout.nearestNode(70,0), entry:{x:63,z:3.5}, remaining:33});
  v.vx = v.speed;
  traffic.fixedStep(1/60);
  assert.ok(traffic.isAiDriven(v));
});

test('a car stopped at an angle gets room to clear the lane without a wanted star', t => {
  const { game, traffic, drive } = testStreet(t, 'medium');
  drive(HARBOR.x, HARBOR.z, HARBOR.yaw);
  const v = traffic.pool.find(o => o.typeId === 'sedan');
  const car = traffic.pool.find(o => o.typeId === 'volta');
  const node = layout.nearestNode(-210, 210);
  const entry = layout.entryPoint(node, 2);
  const x = HARBOR.x + 29;
  let reports = 0;
  game.audio = { honkAt() {} };
  game.police = { reportCrime() { reports++; } };
  game.player.inVehicle = car;
  car.setActive(true);
  car.setKinematic(false);
  car.place(HARBOR.x, entry.z - 2.65, -Math.PI/4);
  car.driver = 'player';
  game.worldTime = 40 - node.off;
  traffic.spawn(v, { d:2, node, entry, x, z:entry.z, remaining:x-entry.x });
  v.aiData.dout = 2;
  for (let i=0; i<640; i++) game.physics.update(1/60, dt => traffic.fixedStep(dt));
  assert.ok(traffic.isAiDriven(v) && v.speed < .1);
  assert.ok(v.x > car.x + 5);
  assert.equal(reports, 0);
  traffic.knock(v, car);
  assert.equal(reports, 0);
  traffic.recycle(v);
  traffic.spawn(v, { d:2, node, entry, x, z:entry.z, remaining:x-entry.x });
  car.vx = 9;
  traffic.knock(v, car);
  assert.equal(reports, 1);
});
