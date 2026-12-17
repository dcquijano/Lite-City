import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HarborPatrol } from '../src/world/HarborPatrol.js';
import { PATROL_PERIOD, posePatrol } from '../src/world/PatrolRoute.js';
import { shoreAt } from '../src/world/CoastRoad.js';

const files = {
  async loadAsync(path) {
    const data = await readFile(new URL('../public/' + path, import.meta.url));
    return new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  },
};

function harbor() {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(-155, 1, 202);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0, 69, 231);
  const materials = new Set();
  return {
    time: 7, camera, scene, env: { nightF: 0 },
    opening: { reducedMotion: { matches: false } },
    city: { water: { position: { y: 0.09 } } },
    assets: {
      geo: { plane: new THREE.PlaneGeometry(), quad: new THREE.PlaneGeometry() },
      mat: {}, tex: { glow: new THREE.Texture(), lightCone: new THREE.Texture() },
    },
    shadowRig: { materials, registerMaterial: m => materials.add(m), unregisterMaterial: m => materials.delete(m) },
  };
}

test('the coastal route closes smoothly, clears the shoreline and faces into each turn', () => {
  const a = new THREE.Group(), b = new THREE.Group();
  for (let t = 0; t < PATROL_PERIOD; t += 0.125) {
    posePatrol(a, t);
    posePatrol(b, t + 0.001);
    const { x, y, z } = a.position;
    assert.ok(y > 14 && z > shoreAt(x) + 6.31);
    const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(a.quaternion);
    assert.ok(forward.dot(b.position.sub(a.position).normalize()) > 0.999);
  }
  posePatrol(a, 0);
  posePatrol(b, PATROL_PERIOD);
  assert.ok(a.position.distanceTo(b.position) < 1e-6);
  assert.ok(a.quaternion.angleTo(b.quaternion) < 1e-6);
});

test('the shipped Blender clip drives both rotors on the pausable game clock', async () => {
  const game = harbor(), patrol = new HarborPatrol(game);
  await patrol.load(game.scene, files);
  const { model, lights } = patrol;
  assert.equal(model.parent, game.scene);
  patrol.update(game.time);
  assert.equal(model.visible, true);
  assert.equal(lights.beam.visible, false);
  const rotors = ['MainRotor', 'TailRotor'].map(name => model.getObjectByName(name));
  const start = rotors.map(r => r.quaternion.clone());
  patrol.update(game.time + 0.025);
  const moved = rotors.map(r => r.quaternion.clone());
  patrol.update(game.time + 0.025);
  rotors.forEach((r, i) => {
    assert.ok(start[i].angleTo(moved[i]) > 0.3);
    assert.ok(r.quaternion.angleTo(moved[i]) < 0.001);
  });
  game.time += 14;
  patrol.update(game.time);
  assert.equal(model.visible, false);
  patrol.replay();
  patrol.update(game.time);
  assert.equal(model.visible, true);
  rotors.forEach((r, i) => assert.ok(start[i].angleTo(r.quaternion) < 0.001));
  game.opening.reducedMotion.matches = true;
  patrol.update(game.time);
  assert.equal(model.visible, false);
  patrol.dispose();
  assert.equal(model.parent, null);
  assert.equal(game.shadowRig.materials.size, 0);
});

test('the night beam ends on the sea as the airframe banks', async () => {
  const game = harbor(), patrol = new HarborPatrol(game);
  game.env.nightF = 1;
  await patrol.load(game.scene, files);
  const { beam, pool } = patrol.lights;
  for (const t of [0, 1.2, 18.4, 35, 54.1]) {
    posePatrol(game.camera, t);
    game.camera.position.z -= 40;
    patrol.update(game.time + t);
    assert.ok(beam.visible && pool.visible);
    const end = beam.localToWorld(new THREE.Vector3(0, -1, 0));
    assert.ok(end.distanceTo(pool.getWorldPosition(new THREE.Vector3())) < 1e-5);
    assert.ok(Math.abs(end.y - (game.city.water.position.y + 0.075)) < 1e-5);
  }
  patrol.dispose();
});

test('a late model response cannot reattach a disposed patrol', async () => {
  const game = harbor(), patrol = new HarborPatrol(game);
  const pending = patrol.load(game.scene, files);
  patrol.dispose();
  await pending;
  assert.equal(game.scene.children.length, 0);
  assert.equal(game.shadowRig.materials.size, 0);
});
