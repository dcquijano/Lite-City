import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { Game } = await import('../src/core/Game.js');
const { Player } = await import('../src/player/Player.js');

function makeStepHarness(activeExcursion = 'cafe') {
  const counts = {
    excursions: 0,
    traffic: 0,
    peds: 0,
    neighborhood: 0,
    services: 0,
    env: 0,
    city: 0,
    playerUpdate: 0,
    cam: 0,
  };
  let envDtLast = null;
  let cityTargetLast = null;
  let cityDtLast = null;

  const focus = { x: 23, z: 196, yaw: 0 };
  const g = Object.create(Game.prototype);
  g.state = 'playing';
  g.time = 10;
  g._autosaveT = 0;
  g._cityFocusVec = new THREE.Vector3();
  g._playerControls = {};
  g.ui = { modalOpen: false, stack: [] };
  g.input = { isActionDown: () => false, wasActionPressed: () => false };
  g.touch = { sync() {} };
  g.excursions = {
    active: activeExcursion,
    indoor: activeExcursion === 'cafe',
    focusLocation: focus,
    update(dt) { if (dt > 0) counts.excursions++; },
  };
  g.player = {
    x: -160, z: 205, yaw: 0, alive: true, inVehicle: null, swimming: false,
    update() { counts.playerUpdate++; },
  };
  g.vehicles = { sampleControls() {}, update() {}, list: [] };
  g.physics = { update() {} };
  g.combat = { update() {} };
  g.police = { update() {} };
  g.emergency = { update() {} };
  g.services = { update(dt) { if (dt > 0) counts.services++; } };
  g.mission = { active: null, intro: 0, update() {} };
  g.life = { update() {} };
  g.pickups = { update() {} };
  g.economy = { stats: { playTime: 0, distance: 0 } };
  g.traffic = { update(dt) { if (dt > 0) counts.traffic++; }, pool: [] };
  g.peds = { update(dt) { if (dt > 0) counts.peds++; } };
  g.neighborhood = { update(dt) { if (dt > 0) counts.neighborhood++; } };
  g.markers = { update() {} };
  g.fx = { update() {} };
  g.effects = { update() {} };
  g.cam = { update() { counts.cam++; } };
  g.camera = new THREE.PerspectiveCamera();
  g.camera.position.set(0, 222, 2.8);
  g.env = {
    sky: {}, stars: {}, moonSprite: {}, rain: {}, splashMesh: {},
    update(dt) { envDtLast = dt; if (dt > 0) counts.env++; },
  };
  g.city = {
    landmarks: { frameFinale() {} },
    update(dt, target) {
      cityDtLast = dt;
      cityTargetLast = target.clone();
      if (dt > 0) counts.city++;
    },
  };
  g.ambient = { update() {} };
  g.audio = { ok: false };

  return { g, counts, getEnvDt: () => envDtLast, getCityDt: () => cityDtLast, getCityTarget: () => cityTargetLast };
}

test('Game.step shares single clock across cafe activity, traffic, peds, neighborhood and services, and freezes on pause', () => {
  const { g, counts, getEnvDt, getCityDt, getCityTarget } = makeStepHarness('cafe');

  // 1. Active cafe visit advances every city system once and uses cafe entrance for chunk focus
  g.step(0.05);
  assert.ok(Math.abs(g.time - 10.05) < 1e-6);
  assert.equal(counts.excursions, 1);
  assert.equal(counts.traffic, 1);
  assert.equal(counts.peds, 1);
  assert.equal(counts.neighborhood, 1);
  assert.equal(counts.services, 1);
  assert.equal(counts.env, 1);
  assert.equal(counts.city, 1);
  assert.equal(counts.playerUpdate, 0);
  assert.equal(counts.cam, 0);
  assert.equal(getEnvDt(), 0.05);
  assert.equal(getCityTarget().x, 23);
  assert.equal(getCityTarget().y, 0);
  assert.equal(getCityTarget().z, 196);

  // 2. Opening Pause freezes every system (dt === 0)
  g.state = 'paused';
  g.step(0.05);
  assert.ok(Math.abs(g.time - 10.05) < 1e-6);
  assert.equal(counts.excursions, 1);
  assert.equal(counts.traffic, 1);
  assert.equal(counts.peds, 1);
  assert.equal(counts.neighborhood, 1);
  assert.equal(counts.services, 1);
  assert.equal(counts.env, 1);
  assert.equal(counts.city, 1);
  assert.equal(getEnvDt(), 0);
  assert.equal(getCityDt(), 0);
});

test('Parked player is protected from damage while an excursion activity is active', () => {
  const p = Object.create(Player.prototype);
  p.alive = true;
  p.health = 100;
  p.game = { state: 'playing', time: 1, cheats: {}, excursions: { active: 'cafe' } };
  p.takeDamage(40, 'traffic');
  assert.equal(p.health, 100);
});
