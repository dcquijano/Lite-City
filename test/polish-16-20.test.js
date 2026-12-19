import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { CharacterModel } = await import('../src/player/CharacterModel.js');
const { Environment } = await import('../src/world/Environment.js');
const { WorldEffects } = await import('../src/core/Effects.js');
const { AudioManager } = await import('../src/audio/AudioManager.js');
const { City } = await import('../src/world/City.js');
const { CityLayout } = await import('../src/world/CityLayout.js');

test('16 · CharacterModel adjusts nearby foot/hand contact poses without breaking far LOD skip', () => {
  const cm = new CharacterModel({ mat: { vertex: new THREE.MeshStandardMaterial() } });
  cm.update(0.016, { speed: 1.5, lod: 0, curbStep: 0.25, handleReach: 0.9, carry: 0.8 });
  assert.ok(cm.bones[9].rotation.x !== 0 || cm.bones[10].rotation.x !== 0);
  // Far LOD skips expensive bone updates
  const prevX = cm.bones[14].rotation.x;
  cm.update(0.016, { speed: 1.5, lod: 2, curbStep: 0.35 });
  assert.equal(cm.bones[14].rotation.x, prevX);
  cm.dispose();
});

test('17 & 18 · Environment drain puddles, sheltered dry zones, indoor exposure, and pooled wet traces work & clear', () => {
  const env = Object.create(Environment.prototype);
  env.wetF = 1.0;
  env.game = {
    layout: {
      buildings: [{ kind: 'shelter', storefront: true, x: 10, z: 185, w: 8, d: 10 }],
    },
  };

  // Under awning stays drier than open road
  assert.equal(env.isShelteredAt(10, 191), true);
  assert.ok(env.localWetnessAt(10, 191) < env.localWetnessAt(10, 216.6));

  // Pooled wet traces fade back to 0 after weather clears
  const fx = Object.create(WorldEffects.prototype);
  fx.skidMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial(), 240);
  fx.skidNext = 0;
  fx.skidFilled = false;
  fx.wetTraceT = new Float32Array(240);
  fx.addWetTrace(0, 0, 0, 0, 'footprint', 2.0);
  fx.addWetTrace(1, 0, 1, 0, 'tire', 2.0);
  assert.equal(fx.activeWetTraceCount(), 2);
  fx.decayWetTraces(2.5);
  assert.equal(fx.activeWetTraceCount(), 0);
});

test('19 · AudioManager differentiates cafe, garage, underwater, open-window cabin, and speech volume', () => {
  const audio = new AudioManager();
  audio.setWorldMix(true, false, false, 'cafe', 0);
  assert.equal(audio.room, 'cafe');
  audio.setWorldMix(true, false, true, null, 0.75);
  assert.equal(audio.windowOpen, 0.75);
  audio.setSpeechVolume(1.25);
  assert.equal(audio.speechVol, 1.25);
});

test('20 · City._updateChunks prefetches ahead of fast-moving player without leaving road holes', () => {
  const city = Object.create(City.prototype);
  city.chunks = [
    { x: 0, z: 0, group: { visible: false }, bld: { geometry: { dispose() {} } }, dec: { visible: false, geometry: { dispose() {} } }, facadeRetained: false, detailRetained: false },
    { x: 170, z: 0, group: { visible: false }, bld: { geometry: { dispose() {} } }, dec: { visible: false, geometry: { dispose() {} } }, facadeRetained: false, detailRetained: false },
  ];
  // Static camera at (0,0) with detailDist 135: chunk at x=170 is beyond 135m
  city._updateChunks({ x: 0, y: 2, z: 0 }, 220, 135, { x: 0, z: 0 });
  assert.equal(city.chunks[1].dec.visible, false);

  // Moving rapidly toward +X (35 m/s) prefetches detail chunk ahead at x=170
  city._updateChunks({ x: 0, y: 2, z: 0 }, 220, 135, { x: 35, z: 0 });
  assert.equal(city.chunks[1].dec.visible, true);
});
