import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Assets } from '../src/core/Assets.js';
import { WetReflections } from '../src/core/WetReflections.js';
import { Rasterizer } from '../src/core/software/Rasterizer.js';
import { CharacterModel } from '../src/player/CharacterModel.js';

globalThis.localStorage = { getItem: () => null, setItem() {} };
const { ThirdPersonCamera } = await import('../src/player/ThirdPersonCamera.js');
const { Environment } = await import('../src/world/Environment.js');
const { HARBOR } = await import('../src/world/HarborStart.js');
const { CityLayout } = await import('../src/world/CityLayout.js');
const { settings } = await import('../src/core/Settings.js');

test('the harbor spawn is on a road and reversing through zero keeps a stable view', () => {
  const layout = new CityLayout();
  assert.equal(layout.surfaceAt(HARBOR.x, HARBOR.z), 'asphalt');
  const v = { ...HARBOR, type: { maxSpeed: 36, size: [1.85, 4.5] }, speed: 0, latSpeed: 0, yawRate: 0 };
  const camera = new THREE.PerspectiveCamera();
  const game = { layout, player: { inVehicle: v }, physics: { raycast: () => null },
    input: { isActionDown: () => false }, canControl: true };
  const rig = new ThirdPersonCamera(game, camera);
  for (const [speed, expected] of [[0, false], [-2, false], [-5, true], [0, true], [0.6, true], [3, false]]) {
    v.speed = speed;
    rig.update(1 / 60);
    assert.equal(rig.reverseView, expected);
    assert.ok(camera.position.toArray().every(Number.isFinite));
  }
});

test('look offsets stay bounded for unkeyed joints and return to neutral', () => {
  const vertex = new THREE.MeshStandardMaterial();
  const model = new CharacterModel({ mat: { vertex } });
  for (let i = 0; i < 280; i++) model.update(1 / 60, { lookPitch: 0.33, lookYaw: -0.57, attack: -1 });
  assert.ok(model.headBone.quaternion.angleTo(model.headPose) < 0.55);
  assert.ok(model.neckBone.quaternion.angleTo(model.neckPose) < 0.28);
  for (let i = 0; i < 100; i++) model.update(1 / 60, { attack: -1 });
  assert.ok(model.headBone.quaternion.angleTo(model.headPose) < 1e-5);
  model.dispose();
  vertex.dispose();
});

test('saved moisture survives a clear spell and manual weather takes precedence', () => {
  const env = Object.create(Environment.prototype);
  env.thunderQueue = [1];
  env.restoreWeather({ state: 'clear', seconds: 89, wet: 0.63 });
  assert.deepEqual(env.captureWeather(), { state: 'clear', seconds: 89, wet: 0.63 });
  assert.equal(env.rainF, 0);
  assert.equal(env.thunderQueue.length, 0);
  env.restoreWeather({ state: 'bad', wet: 1 });
  assert.equal(env.weatherState, 'clear');
  settings.set('weather', 'storm');
  env.restoreWeather({ state: 'clear', wet: 0 });
  assert.equal(env.weatherState, 'storm');
  assert.ok(env.wetF > 0.7);
  settings.set('weather', 'auto');
});

function reflectionScene() {
  let target = 'screen';
  const renderer = {
    getRenderTarget: () => target,
    setRenderTarget: t => { target = t; },
    shadowMap: { autoUpdate: true }, extensions: { has: () => false }, render() {},
  };
  const assets = new Assets();
  assets.mat.road = { visible: true };
  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.25, 400);
  camera.position.set(2, 3.04, 9);
  camera.lookAt(0, 0, 0);
  return { renderer, assets, camera, time: 1, markers: { group: { visible: false } },
    env: { wetF: 0.8, rain: { visible: true } } };
}

test('a single mirrored capture is reused and released as the road dries', () => {
  const scene = reflectionScene();
  const pass = new WetReflections(scene);
  const uniforms = scene.assets.uniforms;
  let count = 0;
  scene.renderer.render = (_, camera) => {
    count++;
    assert.equal(scene.assets.mat.road.visible, false);
    assert.equal(scene.renderer.shadowMap.autoUpdate, false);
    assert.ok(Math.abs(camera.position.y + 2.96) < 1e-5);
    assert.equal(uniforms.uRoadReflection.value, null);
  };
  pass.update(false);
  assert.equal(count, 0);
  pass.update(true);
  scene.time += 0.01;
  pass.update(true);
  assert.equal(count, 1);
  assert.ok(uniforms.uRoadProjection.value.elements.every(Number.isFinite));
  scene.env.wetF = 0;
  pass.update(true);
  assert.equal(pass.target, null);
  assert.equal(uniforms.uMirrorMix.value, 0);
  assert.equal(uniforms.uRoadReflection.value, null);
});

test('a failed reflection capture restores scene visibility, render target and shadows', () => {
  const scene = reflectionScene();
  const pass = new WetReflections(scene);
  scene.renderer.render = () => { throw new Error('capture failed'); };
  assert.throws(() => pass.update(true), /capture failed/);
  assert.equal(scene.renderer.getRenderTarget(), 'screen');
  assert.equal(scene.renderer.shadowMap.autoUpdate, true);
  assert.equal(scene.assets.mat.road.visible, true);
  assert.equal(scene.env.rain.visible, true);
  assert.equal(scene.markers.group.visible, false);
  pass.dispose();
});

const vertex = (x, y, z) => ({ x, y, z, u: 0, v: 0 });
const style = { r: 192, g: 64, b: 80, alpha: 1, double: true, write: true, cutout: 0 };
function viewport() {
  const r = new Rasterizer();
  r.resize({ width: 32, height: 32, data: new Uint8ClampedArray(32 * 32 * 4) });
  r.begin(new THREE.PerspectiveCamera(90, 1, 1, 100), { start: 10, inverseRange: 0.1, r: 0, g: 0, b: 0 });
  return r;
}

test('software depth buffer occludes farther triangles regardless of submission order', () => {
  const r = viewport();
  const mid = 16 * 32 + 16;
  for (const z of [5, 2, 4]) {
    r.draw(vertex(-1, -1, z), vertex(1, -1, z), vertex(0, 1, z), { ...style, r: z * 20 });
  }
  assert.equal(r.depth[mid], 0.5);
  assert.equal(r.pixels[mid * 4], 40);
});

test('software clipping handles near-plane crossings and rejects geometry behind the eye', () => {
  const r = viewport();
  r.draw(vertex(-1, -1, -1), vertex(1, -1, -1), vertex(0, 1, -1), style);
  assert.ok(r.depth.every(d => d === 0));
  r.draw(vertex(-1, -1, 2), vertex(1, -1, 2), vertex(0, 1, 0.1), style);
  assert.ok(r.depth.some(d => d > 0));
  assert.ok(r.depth.every(d => d >= 0 && d <= 1));
});

test('wide scanlines cover shared edges without holes after screen clipping', () => {
  const r = new Rasterizer();
  r.resize({ width: 128, height: 64, data: new Uint8ClampedArray(128 * 64 * 4) });
  r.begin(new THREE.PerspectiveCamera(90, 2, 1, 100), { start: 10, inverseRange: 0.1, r: 0, g: 0, b: 0 });
  const a = vertex(-5, -2, 2), b = vertex(5, -2, 2);
  const c = vertex(5, 2, 2), d = vertex(-5, 2, 2);
  r.draw(a, b, c, style);
  assert.ok(r.depth[32 * 128 + 1] === 0 && r.depth[32 * 128 + 127] > 0);
  r.draw(a, c, d, style);
  assert.ok(r.depth.every(value => value === 0.5));
});
