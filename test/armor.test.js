import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLE_TYPES, TRAFFIC_TYPES, acquireModel, releaseModel } from '../src/vehicles/VehicleTypes.js';
import { integrateDrive } from '../src/vehicles/RoadDynamics.js';

test('SWAT and army vehicles have distinct equipment and stay out of regular traffic', () => {
  const { police, swat, tank } = VEHICLE_TYPES;
  assert.ok(!TRAFFIC_TYPES.includes('swat') && !TRAFFIC_TYPES.includes('tank'));
  assert.ok(police.hp < swat.hp && swat.hp < tank.hp);
  assert.ok(swat.sirenMount[0] > police.sirenMount[0]);
  assert.equal(tank.sirenMount, undefined);
  const model = acquireModel('tank', tank.colors[0]);
  const copy = acquireModel('tank', tank.colors[0]);
  const [height, reach] = tank.muzzle;
  assert.ok(Math.abs(model.turret.boundingBox.max.z - reach) < 1e-5);
  assert.ok(model.turret.boundingBox.min.y < height && model.turret.boundingBox.max.y > height);
  assert.equal(model.tracks.boundingBox.min.y, 0);
  let disposed = 0;
  for (const part of [model.tracks, model.turret]) part.addEventListener('dispose', () => disposed++);
  releaseModel(copy);
  assert.equal(disposed, 0);
  releaseModel(model);
  assert.equal(disposed, 2);
});

test('tank tracks pivot from rest while the SWAT truck needs forward motion', () => {
  const step = (type, steer) => integrateDrive({}, VEHICLE_TYPES[type],
    { throttle: 0, brake: 0, steer, handbrake: false }, 0, 0, 0, 'asphalt', 0, 1, 1 / 60);
  assert.equal(step('tank', 1).forward, 0);
  assert.ok(step('tank', 1).yawRate < 0 && step('tank', -1).yawRate > 0);
  assert.equal(step('swat', 1).yawRate, 0);
});
