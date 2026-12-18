import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CharacterModel, PARAMEDIC_OUTFIT } from '../src/player/CharacterModel.js';
import { TRAFFIC_TYPES, VEHICLE_TYPES } from '../src/vehicles/VehicleTypes.js';
import { PhysicsWorld } from '../src/physics/PhysicsWorld.js';

globalThis.localStorage = { getItem: () => null, setItem() {} };
const { Vehicle } = await import('../src/vehicles/Vehicle.js');

test('ambulance has alternating cab and rear strobes and stays out of ordinary traffic and shops', async t => {
  const game = {
    scene: new THREE.Scene(), time: 0, drawDistanceSq: 220 ** 2, env: {},
    physics: await PhysicsWorld.create(),
    layout: { groundY: () => 0, surfaceAt: () => 'asphalt' },
    assets: { mat: {}, geo: {}, makeBodyMaterial: () => new THREE.MeshStandardMaterial() },
  };
  const van = new Vehicle(game, 'ambulance', null, 'ems');
  t.after(() => { van.dispose(); game.physics.world.free(); });
  assert.ok(!TRAFFIC_TYPES.includes(van.typeId));
  assert.equal(VEHICLE_TYPES.ambulance.price, 0);
  for (const light of [van.sirenR, van.sirenB]) {
    const bounds = light.geometry.boundingBox;
    assert.ok(bounds.min.z < -2.8 && bounds.max.z > 1.3);
    assert.ok(bounds.min.y >= 2.3);
  }
  const camera = new THREE.Vector3(0, 2, 5);
  van.siren = true;
  van.update(.016, camera);
  assert.ok(van.sirenR.visible && !van.sirenB.visible);
  game.time = .2;
  van.update(.016, camera);
  assert.ok(!van.sirenR.visible && van.sirenB.visible);
  van.siren = false;
  van.update(.016, camera);
  assert.ok(!van.sirenR.visible && !van.sirenB.visible);
});

test('conversation loops, and a treating medic keeps planted knees and reaches toward the patient', t => {
  const vertex = new THREE.MeshStandardMaterial();
  const model = new CharacterModel({ mat: { vertex } }, PARAMEDIC_OUTFIT);
  t.after(() => { model.dispose(); vertex.dispose(); });
  const sample = (gesture, frames) => {
    for (let i = 0; i < frames; i++) model.update(.05, { gesture });
    model.group.updateMatrixWorld(true);
    return model.handR.getWorldPosition(new THREE.Vector3());
  };
  const greeting = sample('chat', 12);
  assert.ok(greeting.distanceTo(sample('chat', 25)) > .2);
  assert.ok(greeting.distanceTo(sample('chat', 27)) < .001);
  const down = sample('treat', 6);
  assert.ok(down.y < .33 && down.z > .55);
  const knee = model.bones[10].getWorldPosition(new THREE.Vector3());
  assert.ok(knee.y > 0 && knee.y < .1);
  const up = sample('treat', 7);
  assert.ok(up.y > down.y + .04);
  assert.ok(knee.distanceTo(model.bones[10].getWorldPosition(new THREE.Vector3())) < .001);
  assert.ok(down.distanceTo(sample('treat', 49)) < .001);
  model.update(.05, { gesture: 'treat', speed: 1.5 });
  assert.equal(model.curState, 'walk');
});
