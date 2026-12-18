import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CityLayout } from '../src/world/CityLayout.js';
import { onByway } from '../src/world/CoastRoad.js';
import { trafficDemand } from '../src/ai/DrivingPolicy.js';
import { coastSlots, coastExit } from '../src/ai/ParkwayTraffic.js';
import { VEHICLE_TYPES } from '../src/vehicles/VehicleTypes.js';
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { settings } = await import('../src/core/Settings.js');
const { Vehicle } = await import('../src/vehicles/Vehicle.js');
const { TrafficManager } = await import('../src/ai/TrafficManager.js');

const layout = new CityLayout();

function street() {
  const node = layout.nearestNode(70, 0);
  const game = {
    layout, player: { x:30, z:-10, alive:true }, state:'playing',
    vehicles:{ list:[] }, peds:{ pool:[] },
    env:{ wetF:0, fogF:0, stormF:0 }, worldTime:40-node.off,
  };
  const traffic = new TrafficManager(game);
  const v = {
    typeId:'sedan', type:VEHICLE_TYPES.sedan, role:'traffic', controls:{},
    setKinematic(flag) { this.kinematic = flag; },
    setActive(flag) { this.active = flag; },
    resetState() {},
    place(x,z,yaw) { Object.assign(this,{x,z,yaw,vx:0,vz:0}); },
    body:{ setNextKinematicTranslation(){}, setNextKinematicRotation(){} },
    kinematicStep:Vehicle.prototype.kinematicStep,
    distTo:Vehicle.prototype.distTo,
  };
  traffic.pool.push(v);
  game.vehicles.list.push(v);
  const entry = layout.entryPoint(node, 0);
  traffic.spawn(v, { x:14, z:3.5, d:0, node, entry, remaining:49 });
  Object.assign(v.aiData, { cruise:12, dout:0, outDir:[1,0], exit:layout.exitPoint(node,0) });
  v.speed = 10;
  const step = frames => {
    for (let i=0; i<frames; i++) traffic.fixedStep(1/60);
  };
  return { traffic, v, game, step };
}

function ambulance(game, options = {}) {
  const van = {
    active:true, kinematic:true, role:'ems', driver:'medic', siren:true,
    type:VEHICLE_TYPES.summit, speed:16, vx:16, vz:0,
    x:-7, z:0, yaw:Math.PI/2, ...options,
  };
  game.vehicles.list.push(van);
  return van;
}

test('traffic peaks during both commutes and honors disabled and capped density', () => {
  const { traffic, game } = street();
  settings.applyPreset('medium');
  settings.set('trafficDensity', 1);
  for (const [hour, expected] of [[2,18], [8,35], [12,28], [17.5,35], [20,28]]) {
    game.env.hourOfDay = hour;
    assert.equal(traffic.targetCount, expected);
  }
  assert.ok(trafficDemand(9.5) < trafficDemand(9) && trafficDemand(9.5) > trafficDemand(10));
  game.env.hourOfDay = 8;
  settings.set('trafficDensity', 2);
  assert.equal(traffic.targetCount, 56);
  settings.set('trafficDensity', 0);
  assert.equal(traffic.targetCount, 0);
  settings.set('trafficDensity', 1);
});

test('traffic eases right for sirens from behind or ahead and returns to its lane', () => {
  for (const role of ['ems', 'police']) {
    const { game, v, step } = street();
    const van = ambulance(game, role === 'ems' ? {} : { role, x:50, vx:-16, yaw:-Math.PI/2 });
    step(1);
    assert.equal(v.aiData.signal, 1);
    assert.ok(v.braking && v.z < 3.51);
    step(100);
    assert.ok(v.speed <= 5.1 && v.z > 4 && v.z + v.type.size[0]/2 < 7);
    van.siren = false;
    step(120);
    assert.equal(v.aiData.signal, 0);
    assert.ok(v.speed > 8 && Math.abs(v.z - 3.5) < .22);
  }
});

test('no swerve into a pedestrian or parked car, or for a departing siren', () => {
  const { game, v, step } = street();
  const van = ambulance(game, {x:42});
  step(1);
  assert.equal(v.aiData.signal, 0);
  van.x = -3;
  game.peds.pool.push({active:true,alive:true,x:24,z:5.25});
  step(1);
  assert.equal(v.aiData.signal, 0);
  game.peds.pool.length = 0;
  ambulance(game, { x:23, z:5.9, speed:0, siren:false, role:'parked' });
  step(1);
  assert.equal(v.aiData.signal, 0);
  assert.ok(v.braking);
});

test('drivers wait before a green intersection for a crossing ambulance or a blocked exit', () => {
  for (const crossing of [true, false]) {
    const { game, v, step } = street();
    const other = ambulance(game, crossing
      ? {x:70,z:-23,yaw:0,vx:0,vz:16}
      : {x:82,z:3.5,speed:0,vx:0,role:'parked',siren:false});
    step(460);
    assert.ok(v.x > 54 && v.x < 57 && v.speed < .1);
    other.active = false;
    step(180);
    assert.ok(v.x > 63);
  }
});

test('a paramedic crossing the road keeps a safe gap from existing and new traffic', () => {
  const { game, traffic, v, step } = street();
  game.emergency = { medic:{ active:true, x:36, z:3.5 } };
  assert.equal(traffic.laneFree(v, {x:37,z:3.5,d:0}), false);
  step(380);
  assert.ok(v.x > 28 && v.x < 32 && v.speed < .2);
  game.emergency.medic.active = false;
  step(150);
  assert.ok(v.x > 36);
});

test('both parkway lanes remain on pavement around every bend and rejoin the grid', () => {
  const { game, traffic, v, step } = street();
  const slots = [];
  coastSlots({x:-510,z:210}, s => slots.push(s));
  const routes = new Set(slots.map(s => s.road));
  assert.equal(routes.size, 2);
  assert.ok(slots.every(s => layout.onRoad(s.x,s.z)));
  for (const road of routes) {
    const node = layout.nearestNode(road.start.x, road.start.z);
    const entry = layout.entryPoint(node, road.d);
    game.worldTime = 40 - node.off;
    assert.equal(coastExit(node, road.d), road);
    const race = { active:{ def:{ rivals:true } } };
    assert.equal(coastExit(node, road.d, race), null);
    coastSlots({x:560,z:90}, () => assert.fail('active race'), race);
    traffic.spawn(v, { x:entry.x, z:entry.z, node, entry, d:road.d, remaining:0 });
    Object.assign(v.aiData, { dout:road.d, departure:road, cruise:16 });
    step(90);
    assert.equal(v.aiData.mode, 'parkway');
    let frames = 0;
    while (v.aiData.mode === 'parkway' && frames++ < 20000) {
      step(1);
      assert.ok(onByway(v.x,v.z,5), 'out of lane near ' + v.x + ', ' + v.z);
    }
    assert.equal(v.aiData.mode, 'lane');
    assert.equal(v.aiData.node, layout.nearestNode(road.end.x, road.end.z));
  }
});
