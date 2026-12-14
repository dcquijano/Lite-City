import test from 'node:test';
import assert from 'node:assert/strict';
import { integrateDrive, traction } from '../src/vehicles/RoadDynamics.js';
import { VEHICLE_TYPES, acquireModel, releaseModel, wheelGeometry } from '../src/vehicles/VehicleTypes.js';
import { planExit, turnSignal, followingSpeed, approachSpeed, cruiseSpeed } from '../src/ai/DrivingPolicy.js';
import { CityLayout } from '../src/world/CityLayout.js';

const city = new CityLayout();
const dt = 1 / 60;
const pedal = { throttle: 0, brake: 1, steer: 0, handbrake: false };

function stoppingDistance(type, wetness) {
  const v = { forward: 20 };
  let distance = 0;
  for (let i = 0; i < 600 && v.forward > 0; i++) {
    integrateDrive(v, type, pedal, v.forward, 0, 0, 'asphalt', wetness, 1, dt);
    distance += v.forward * dt;
    assert.ok(v.forward >= 0);
  }
  assert.equal(v.forward, 0);
  return distance;
}

for (const [name, type] of Object.entries(VEHICLE_TYPES)) {
  test(name + ' stops without reversing and needs more space in rain', () => {
    const dry = stoppingDistance(type, 0);
    const wet = stoppingDistance(type, 1);
    assert.ok(dry > 15 && dry < 23);
    assert.ok(wet > dry * 1.35 && wet < dry * 1.55);
  });
}

test('braking shares available grip with cornering and loose surfaces slip more', () => {
  const steer = { ...pedal, steer: 1 };
  const step = (surface, wetness, brake) => integrateDrive({}, VEHICLE_TYPES.sedan,
    { ...steer, brake }, 22, 3, 0, surface, wetness, 1, dt);
  const dry = step('asphalt', 0, 0);
  const braking = step('asphalt', 0, 1);
  const wet = step('asphalt', 1, 1);
  assert.ok(braking.lateral > dry.lateral && wet.lateral > braking.lateral);
  assert.ok(Math.abs(wet.yawRate) < Math.abs(braking.yawRate));
  assert.ok(step('grass', 1, 0).lateral > dry.lateral);
  assert.equal(traction('wood', 5), traction('wood', 1));
});

test('parked handbrake stays put, reverse inverts steering', () => {
  const step = (speed, handbrake) => integrateDrive({}, VEHICLE_TYPES.sedan,
    { ...pedal, steer: 1, handbrake }, speed, 0, 0, 'asphalt', 0, 1, dt);
  assert.equal(step(0, true).forward, 0);
  assert.ok(step(0, false).forward < 0);
  assert.ok(step(4, false).yawRate * step(-4, false).yawRate < 0);
});

test('every approach at all 143 intersections leads to a valid exit without a U-turn', () => {
  assert.equal(city.nodes.length, 143);
  const choices = [0, 0.2, 0.4, 0.56, 0.79, 0.9999];
  for (const node of city.nodes) {
    for (let direction = 0; direction < 4; direction++) {
      const back = (direction + 2) % 4;
      if (!city.neighbor(node, back)) continue;
      const exits = new Set(choices.map(n => planExit(city, node, direction, () => n)));
      for (let d = 0; d < 4; d++) {
        assert.equal(exits.has(d), d !== back && !!city.neighbor(node, d));
      }
    }
  }
  assert.equal(turnSignal(3, 0), 1);
  assert.equal(turnSignal(0, 3), -1);
  assert.equal(turnSignal(2, 2), 0);
});

test('traffic obeys standing queues and allows room for wet roads and fog', () => {
  assert.equal(followingSpeed(2, 0, 0, 0), 0);
  assert.equal(followingSpeed(-3, 14, 0, 0), 0);
  assert.ok(followingSpeed(18, 12, 1, 1) < followingSpeed(18, 12, 0, 0));
  assert.ok(approachSpeed(12, 0, 1) < approachSpeed(12, 0, 0));
  assert.equal(approachSpeed(-2, 0, 1), 0);
  assert.ok(cruiseSpeed(12, 1, 1, 1) < cruiseSpeed(12, 0, 0, 0));
});

test('lot markings and ground height agree with the driveway footprint', () => {
  const lots = city.blocks.filter(b => b.driveway);
  assert.ok(lots.some(b => b.type === 'garage'));
  for (const b of lots) {
    const lot = b.driveway;
    const x = (lot.x0 + lot.x1) / 2, z = (lot.z0 + lot.z1) / 2;
    assert.equal(city.surfaceAt(x, z), 'asphalt', b.type);
    assert.equal(city.groundY(x, z), 0.085);
  }
});

test('vehicle geometry is shared, finite and matches the wheel radius', () => {
  for (const [name, type] of Object.entries(VEHICLE_TYPES)) {
    const model = acquireModel(name, type.colors[0]);
    const copy = acquireModel(name, type.colors[0]);
    assert.equal(copy, model);
    assert.ok(model.body.attributes.position.array.every(Number.isFinite));
    const wheel = wheelGeometry(name);
    wheel.computeBoundingBox();
    assert.ok(Math.abs(wheel.boundingBox.max.y - type.wheel.r) < 0.025, name);
    releaseModel(copy);
    assert.equal(model.refs, 1);
    releaseModel(model);
    assert.equal(model.refs, 0);
  }
});

test('nearby traffic waits behind a standing queue beyond the recycle timeout', async () => {
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  const { TrafficManager } = await import('../src/ai/TrafficManager.js');
  const node = city.node(3, 3);
  const entry = city.entryPoint(node, 0);
  const car = {
    active: true, kinematic: true, role: 'traffic', driver: 'npc', type: VEHICLE_TYPES.sedan,
    x: entry.x - 36, z: entry.z, yaw: Math.PI / 2, speed: 0, controls: {},
    aiData: { node, entry, d: 0, dout: 0, mode: 'lane', cruise: 12, panic: 0, honkCd: 0, blockedT: 0 },
    kinematicStep(dt) { this.x += dt * this.speed; },
  };
  const leader = { active: true, kinematic: true, type: car.type, x: car.x + 6, z: car.z, vx: 0, vz: 0 };
  const game = { layout: city, player: { x: car.x + 8, z: car.z + 6 }, worldTime: 40 - node.off, // Hold green to isolate queue behavior.
    env: { wetF: 0.5, fogF: 0, stormF: 0 }, vehicles: { list: [car, leader] }, peds: { pool: [] } };
  const manager = new TrafficManager(game);
  manager.pool = [car];
  const start = car.x;
  for (let i = 0; i < 1200; i++) manager.fixedStep(dt);
  assert.equal(car.x, start);
  assert.equal(car.braking, true);
  assert.ok(car.aiData.blockedT > 16);
  leader.active = false;
  manager.fixedStep(dt);
  assert.ok(car.x > start);
});
