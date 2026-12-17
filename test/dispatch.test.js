import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CityLayout } from '../src/world/CityLayout.js';
import { makeRng } from '../src/utils/math.js';
import { Assets } from '../src/core/Assets.js';
import { PhysicsWorld } from '../src/physics/PhysicsWorld.js';

globalThis.localStorage = { getItem: () => null, setItem() {} };
const { PoliceManager } = await import('../src/police/PoliceManager.js');
const { VehicleManager } = await import('../src/vehicles/VehicleManager.js');
const { CombatSystem } = await import('../src/combat/CombatSystem.js');
const { HUD } = await import('../src/ui/HUD.js');

async function scene(t) {
  t.mock.method(Math, 'random', makeRng(4073));
  const game = {
    time: 1, state: 'playing', canControl: true, scene: new THREE.Scene(),
    player: { x: 0, z: 0, alive: true, anim: {} }, camera: new THREE.PerspectiveCamera(),
    layout: new CityLayout(), physics: await PhysicsWorld.create(),
    traffic: { pool: [] }, peds: { pool: [] }, economy: { stats: { crimes: 0 } },
    getTargets() { return this.police.activeCops; },
    assets: new Assets(), audio: { wantedUp() {}, wantedDown() {}, gunshot() {}, explosion() {} },
    events: { emit() {} }, fx: { sparks() {}, explosion() {} }, env: { nightF: 0 },
  };
  game.assets.mat.vertex = new THREE.MeshStandardMaterial();
  game.vehicles = new VehicleManager(game);
  game.combat = new CombatSystem(game);
  game.police = new PoliceManager(game);
  game.police.init();
  game.police.inView = () => false;
  t.after(() => {
    for (const v of game.vehicles.list) v.dispose();
    for (const c of game.police.cops) c.destroy();
    game.combat.dispose();
    game.assets.mat.vertex.dispose();
    game.physics.dispose();
  });
  return game;
}

test('crime escalation, specialist dispatch, de-escalation and stolen vehicles share the same pools', async t => {
  const { police } = await scene(t);
  const crime = () => police.reportCrime('kill_cop', 0, 0);
  const fleet = () => police.cars.filter(v => v.driver === 'cop');
  function check(stars, weapon, count, swat, tanks) {
    assert.equal(police.wanted, stars);
    for (let i = 0; i < 12; i++) police.maintainUnits();
    assert.equal(police.activeCops.length, count);
    for (const cop of police.activeCops) {
      assert.equal(cop.model.weaponKind, weapon);
      assert.equal(cop.model.outfit.style, cop.unit);
      assert.equal(cop.model.outfit.backpack, stars >= 4);
      assert.equal(cop.health, cop.maxHealth);
    }
    assert.equal(fleet().filter(v => v.typeId === 'swat' && v.siren).length, swat);
    assert.equal(fleet().filter(v => v.typeId === 'tank' && !v.siren).length, tanks);
    for (const v of fleet()) {
      police.driveCar(v, 1 / 60);
      assert.ok(Number.isFinite(v.controls.steer) && Number.isFinite(v.controls.throttle));
    }
  }
  crime(); check(3, 'pistol', 3, 0, 0);
  crime(); check(4, 'smg', 5, 2, 0);
  crime(); check(5, 'smg', 6, 4, 0);
  crime(); crime(); check(6, 'rifle', 8, 4, 2);
  const tank = fleet().find(v => v.typeId === 'tank');
  tank.driver = 'player';
  check(6, 'rifle', 8, 4, 2);
  police.setWanted(5); check(5, 'smg', 6, 4, 0);
  police.setWanted(2); check(2, 'pistol', 2, 0, 0);
  police.reset();
  assert.equal(tank.active, true);
  assert.equal(fleet().length, 0);
  assert.equal(police.activeCops.length, 0);
});

test('army reinforcements can reach the outer parkway beyond the street grid', async t => {
  const { player, police, layout } = await scene(t);
  player.x = -639; player.z = -25;
  police.setWanted(6);
  police.maintainUnits();
  const tank = police.cars.find(v => v.active);
  assert.equal(tank.typeId, 'tank');
  assert.equal(layout.waterDepthAt(tank.x, tank.z), 0);
  assert.equal(police.activeCops[0].unit, 'army');
  assert.deepEqual(police.lastKnown, { x: -639, z: -25 });
});

test('the sixth HUD star and response name clear on cooldown', () => {
  const on = new Set();
  const stars = { style: {}, dataset: {}, classList: { toggle() {} }, setAttribute() {},
    children: Array.from({ length: 6 }, (_, i) => ({
      classList: { toggle: (_, value) => value ? on.add(i) : on.delete(i) },
    })),
  };
  const hud = { el: { stars } };
  for (const [n, unit] of [[6, 'ARMY'], [5, 'SWAT'], [4, 'SWAT'], [3, ''], [0, '']]) {
    HUD.prototype.setWanted.call(hud, n, false);
    assert.equal(stars.dataset.unit, unit);
    assert.equal(on.size, n);
  }
});

test('a tank follows aim and respects cover, reload, and AI sight restrictions', async t => {
  const g = await scene(t);
  const tank = g.vehicles.create('tank');
  tank.place(0, 0, Math.PI / 2);
  g.physics.addStaticBox(0, 2, 20, 5, 2, 1);
  g.physics.update(1 / 60);
  const impacts = [];
  g.onExplosion = (...args) => impacts.push(args);
  g.cam = { addShake() {}, yaw: 0, getAimRay: () => ({ ox: 0, oy: 2.5, oz: -6, dx: 0, dy: 0, dz: 1 }) };
  g.input = { isActionDown: id => id === 'attack' };
  g.player.inVehicle = tank;
  g.combat.update(0.016);
  assert.equal(tank.turret.rotation.y, -Math.PI / 2);
  assert.equal(impacts.length, 1);
  assert.equal(impacts[0][5], 'player');
  assert.ok(Math.abs(impacts[0][1] - 19) < 0.01);
  g.combat.update(0.016);
  assert.equal(impacts.length, 1);
  g.time += 3;
  g.player.inVehicle = null;
  assert.equal(g.combat.cannonReady(tank), true);
  g.combat.trackTankTarget(tank, 0, 17, 0.1);
  assert.equal(impacts.length, 1);
  g.police.seenNow = true;
  g.combat.trackTankTarget(tank, 0, 35, 0.1);
  assert.equal(impacts.length, 1);
  g.combat.trackTankTarget(tank, 0, 17, 0.1);
  assert.equal(impacts.length, 2);
  assert.equal(impacts[1][5], 'cop');
});

test('cannon can hit foot units and shells splash at the waterline instead of exploding on the bed', async t => {
  const g = await scene(t);
  const tank = g.vehicles.create('tank');
  tank.place(0, 0, 0);
  g.player.inVehicle = tank;
  g.cam = { addShake() {}, yaw: 0, getAimRay: () => ({ ox: 0, oy: 1.5, oz: -6, dx: 0, dy: 0, dz: 1 }) };
  g.input = { isActionDown: id => id === 'attack' };
  g.police.spawnCopAt(0, 25, 'army');
  const impacts = [];
  g.onExplosion = (x,z) => impacts.push(z);
  g.combat.update(0.016);
  assert.equal(impacts.length, 1);
  assert.ok(Math.abs(impacts[0] - 25) < 0.5);
  tank.place(-485, 0, -Math.PI / 2);
  let water;
  g.fx.waterSplash = (x,y,z) => { water = { x,y,z }; };
  g.combat.fireCannon(tank, -505, -0.5, 0, 'player', true);
  assert.equal(impacts.length, 1);
  assert.ok(g.layout.inWater(water.x, water.z));
  assert.ok(Math.abs(water.y - 0.08) < 0.01);
});
