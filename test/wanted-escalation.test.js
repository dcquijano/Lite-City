import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CityLayout } from '../src/world/CityLayout.js';
import { makeRng } from '../src/utils/math.js';
import { Assets } from '../src/core/Assets.js';
import { PhysicsWorld } from '../src/physics/PhysicsWorld.js';
import { integrateDrive } from '../src/vehicles/RoadDynamics.js';
import { VEHICLE_TYPES } from '../src/vehicles/VehicleTypes.js';
import {
  BLOCK_MAX, BLOCK_MIN, STRIP_OFFSET, planBarricade, toLocal, toWorld,
} from '../src/police/Roadblocks.js';
import {
  computePursuitTarget, pickFootSearchPoint, pickSearchNode,
} from '../src/police/PursuitTactics.js';

globalThis.localStorage = { getItem: () => null, setItem() {} };
const { PoliceManager } = await import('../src/police/PoliceManager.js');
const { VehicleManager } = await import('../src/vehicles/VehicleManager.js');
const { CombatSystem } = await import('../src/combat/CombatSystem.js');
const { Player } = await import('../src/player/Player.js');

async function makeScene(t) {
  t.mock.method(Math, 'random', makeRng(7919));
  const rotorCalls = [];
  const tracers = [];
  const toasts = [];
  const game = {
    time: 10, state: 'playing', canControl: true, drawDistanceSq: 220 * 220,
    scene: new THREE.Scene(),
    player: { x: 0, z: 0, yaw: 0, alive: true, diveDepth: 0, speedNow: 0, inVehicle: null, anim: {}, takeDamage() {} },
    camera: new THREE.PerspectiveCamera(),
    layout: new CityLayout(),
    physics: await PhysicsWorld.create(),
    traffic: { pool: [] },
    peds: { pool: [] },
    economy: { stats: { crimes: 0 } },
    getTargets() { return this.police.activeCops; },
    assets: new Assets(),
    audio: {
      wantedUp() {}, wantedDown() {}, gunshot() {}, explosion() {},
      updateRotor(...args) { rotorCalls.push(args); },
    },
    hud: {
      setWanted() {}, setArrest() {},
      toast(...args) { toasts.push(args); },
    },
    events: { emit() {} },
    fx: { sparks() {}, explosion() {}, waterSplash() {} },
    env: { nightF: 0, wetF: 0 },
  };
  game.assets.mat.vertex = new THREE.MeshStandardMaterial();
  game.assets.geo.plane = new THREE.PlaneGeometry(1, 1);
  game.assets.geo.plane.rotateX(-Math.PI / 2);
  game.assets.tex.glow = new THREE.Texture();
  game.assets.tex.lightCone = new THREE.Texture();
  game.vehicles = new VehicleManager(game);
  game.combat = new CombatSystem(game);
  const origTracer = game.combat.addTracer.bind(game.combat);
  game.combat.addTracer = (...args) => { tracers.push(args); return origTracer(...args); };
  game.police = new PoliceManager(game);
  game.police.init();
  game.police.inView = () => false;
  t.after(() => {
    game.police.dispose();
    for (const v of game.vehicles.list) v.dispose();
    for (const c of game.police.cops) c.destroy();
    game.combat.dispose();
    game.assets.mat.vertex.dispose();
    game.assets.geo.plane.dispose();
    game.assets.tex.glow.dispose();
    game.assets.tex.lightCone.dispose();
    game.physics.dispose();
  });
  return { game, rotorCalls, tracers, toasts };
}

test('barricade planner picks a dry street ahead facing the player and transforms spike coordinates cleanly', () => {
  const layout = new CityLayout();
  const player = { x: 0, z: 70 };
  const heading = { x: 0, z: -1 };
  const plan = planBarricade(layout, player, heading);
  assert.ok(plan, 'expected a barricade spot ahead on the city grid');
  assert.ok(plan.dist >= BLOCK_MIN && plan.dist <= BLOCK_MAX);
  assert.equal(layout.waterDepthAt(plan.x, plan.z), 0);
  assert.equal(layout.onRoad(plan.x, plan.z), true);

  // Spike strip at local (0, -STRIP_OFFSET) must sit closer to the player than the barricade center.
  const stripWorld = toWorld(plan, 0, -STRIP_OFFSET);
  const dCenter = Math.hypot(plan.x - player.x, plan.z - player.z);
  const dStrip = Math.hypot(stripWorld.x - player.x, stripWorld.z - player.z);
  assert.ok(dStrip < dCenter - STRIP_OFFSET * 0.5, 'spike strip should lie on the player side');

  const roundTrip = toLocal(plan, stripWorld.x, stripWorld.z);
  assert.ok(Math.abs(roundTrip.across) < 1e-6);
  assert.ok(Math.abs(roundTrip.along + STRIP_OFFSET) < 1e-6);

  // Existing barricade blocks re-selecting the same spot.
  const second = planBarricade(layout, player, heading, { taken: [plan] });
  if (second) {
    assert.ok(Math.hypot(second.x - plan.x, second.z - plan.z) >= 70);
  }
});

test('roadblocks deploy at 3 stars, shred wheeled tires on spike strips, spare tanks, and clean up colliders', async t => {
  const { game } = await makeScene(t);
  const baseStatics = game.physics.staticCount;
  game.player.x = 0; game.player.z = 70;
  game.police.roadblocks.heading = { x: 0, z: -1 };

  // Below 3 stars, no roadblocks deploy.
  game.police.setWanted(2);
  game.police.roadblocks.update(0.1);
  assert.equal(game.police.roadblocks.blocks.length, 0);

  // At 3 stars, 1 police roadblock deploys with solid colliders and 2 posted officers.
  game.police.setWanted(3);
  game.police.roadblocks.cooldown = 0;
  game.police.roadblocks.update(0.1);
  assert.equal(game.police.roadblocks.blocks.length, 1);
  const block = game.police.roadblocks.blocks[0];
  assert.equal(block.kind, 'roadblock');
  assert.ok(block.colliders.length >= 2);
  assert.ok(game.physics.staticCount > baseStatics);
  assert.equal(block.cops.length, 2);
  assert.ok(block.cops.every(c => c.post && c.active));

  // Driving a wheeled car across the spike strip shreds tires; tanks stay immune.
  const stripWorld = toWorld(block, 0, -STRIP_OFFSET);
  const sedan = game.vehicles.create('sedan', 0xffffff, 'parked');
  sedan.driver = 'player';
  sedan.place(stripWorld.x, stripWorld.z, block.yaw);
  sedan.speed = 18;
  const tank = game.vehicles.create('tank', 0x657448, 'parked');
  tank.driver = 'player';
  tank.place(stripWorld.x, stripWorld.z, block.yaw);
  tank.speed = 12;

  game.police.roadblocks.catchTires();
  assert.equal(sedan.flat, 2);
  assert.equal(tank.flat, 0);

  // Flat tires cap top speed and induce steering pull in RoadDynamics.
  const healthy = integrateDrive({}, VEHICLE_TYPES.sedan, { throttle: 1, brake: 0, steer: 0, handbrake: false }, 22, 0, 0, 'asphalt', 0, 1, 0.1, 0, 0);
  const shredded = integrateDrive({}, VEHICLE_TYPES.sedan, { throttle: 1, brake: 0, steer: 0, handbrake: false }, 22, 0, 0, 'asphalt', 0, 1, 0.1, 4, 1);
  assert.ok(shredded.forward < healthy.forward);
  assert.ok(Math.abs(shredded.yawRate) > 0.01);

  // Full repair replaces shredded tires.
  sedan.repair();
  assert.equal(sedan.flat, 0);

  // At 6 stars an army checkpoint deploys with 4 army officers.
  game.police.setWanted(6);
  game.police.roadblocks.cooldown = 0;
  game.police.roadblocks.update(0.1);
  const checkpoint = game.police.roadblocks.blocks.find(b => b.kind === 'checkpoint');
  assert.ok(checkpoint, 'expected an army checkpoint at 6 stars');
  assert.equal(checkpoint.cops.length, 4);
  assert.ok(checkpoint.cops.every(c => c.unit === 'army'));

  // Resetting removes every static collider and releases posted officers.
  game.police.reset();
  assert.equal(game.police.roadblocks.blocks.length, 0);
  assert.equal(game.physics.staticCount, baseStatics);
});

test('pursuit helicopter deploys at 4 stars, spots from above, fires as army gunship at 6 stars, and departs at 0 stars', async t => {
  const { game, rotorCalls, tracers } = await makeScene(t);
  game.env.nightF = 1;
  game.camera.position.set(0, 6, 15);

  // No helicopter below 4 stars.
  game.police.setWanted(3);
  game.police.heli.update(0.1);
  assert.equal(game.police.heli.active, false);

  // Deploys police helicopter at 4 stars.
  game.police.setWanted(4);
  game.police.heli.update(0.1);
  assert.equal(game.police.heli.active, true);
  assert.equal(game.police.heli.kind, 'police');
  assert.ok(game.police.heli.blip);

  // Move helicopter overhead in clear view: sees player, enables night searchlight, plays rotor loop, does not fire.
  game.police.heli.pos.set(15, 40, 15);
  game.police.heli.phase = 'hunt';
  game.time += 1;
  assert.equal(game.police.heli.sees(game.player), true);
  game.police.heli.update(0.1);
  assert.equal(game.police.heli.parts.beam.visible, true);
  assert.ok(rotorCalls.length > 0 && rotorCalls.at(-1)[0] > 0);
  assert.equal(tracers.length, 0);

  // Diving underwater hides the player from aerial sight.
  game.player.diveDepth = 1.2;
  game.time += 1;
  assert.equal(game.police.heli.sees(game.player), false);
  game.player.diveDepth = 0;

  // At 6 stars, deploys army helicopter which fires on spotted targets.
  game.police.heli.reset();
  game.police.setWanted(6);
  game.police.heli.update(0.1);
  assert.equal(game.police.heli.kind, 'army');
  game.police.heli.pos.set(10, 46, 10);
  game.police.heli.phase = 'hunt';
  game.police.heli.fireT = 0;
  game.time += 1;
  assert.equal(game.police.heli.sees(game.player), true);
  game.police.heli.update(0.1);
  assert.ok(tracers.length >= 1, 'army helicopter should fire at spotted target');

  // Clearing wanted transitions helicopter to leave and reset silences rotor.
  game.police.setWanted(0);
  game.police.heli.update(0.1);
  assert.equal(game.police.heli.phase, 'leave');
  game.police.heli.reset();
  assert.equal(game.police.heli.active, false);
  assert.equal(rotorCalls.at(-1)[0], -1);
});

test('coordinated pursuit assigns lead, intercept and flank targets and fans out when searching last known location', async t => {
  const { game } = await makeScene(t);
  const pv = { x: 0, z: 0, vx: 0, vz: -20, yaw: Math.PI, speed: 20 };
  const player = { x: 0, z: 0, inVehicle: pv };
  const copCar = { x: 0, z: 40 };
  const lastKnown = { x: 10, z: -20 };

  const lead = computePursuitTarget({}, { roleIndex: 0, stars: 5, seen: true, player, vehicle: copCar, lastKnown, maxSpeed: 30 });
  const intercept = computePursuitTarget({}, { roleIndex: 1, stars: 5, seen: true, player, vehicle: copCar, lastKnown, maxSpeed: 30 });
  const flank = computePursuitTarget({}, { roleIndex: 2, stars: 5, seen: true, player, vehicle: copCar, lastKnown, maxSpeed: 30 });

  assert.equal(lead.mode, 'lead');
  assert.equal(lead.x, 0);
  assert.equal(lead.z, 0);

  assert.equal(intercept.mode, 'intercept');
  assert.ok(intercept.z < -8, 'intercept should aim ahead of player velocity');

  assert.equal(flank.mode, 'flank');
  assert.ok(Math.abs(flank.x) > 4, 'flanker should offset laterally to box in the player');

  // Searching fans out across distinct dry intersections & walkable foot points around lastKnown.
  const n0 = pickSearchNode(game.layout, lastKnown, 0, 1);
  const n1 = pickSearchNode(game.layout, lastKnown, 1, 1);
  assert.ok(n0.x !== n1.x || n0.z !== n1.z, 'searching patrol cars should spread to different intersections');
  assert.equal(game.layout.waterDepthAt(n0.x, n0.z), 0);

  const f0 = pickFootSearchPoint(game.layout, lastKnown, 0, 1);
  const f1 = pickFootSearchPoint(game.layout, lastKnown, 1, 1);
  assert.ok(Math.hypot(f0.x - f1.x, f0.z - f1.z) > 1);
  assert.equal(game.layout.insideBuilding(f0.x, f0.z, 0.5), false);

  // PoliceManager enters searching state when line of sight is lost.
  game.police.setWanted(4);
  game.police.lastKnown = { x: 0, z: 0 };
  game.player.x = 280; game.player.z = 280;
  game.police.update(0.2);
  assert.equal(game.police.seenNow, false);
  assert.equal(game.police.searching, true);
  assert.ok(game.police.lostT > 0);
});

test('custody sequence puts the player hands-up and switches nearby officers to arrest aim', async t => {
  const { game } = await makeScene(t);
  game.cam = { yaw: 0, pitch: 0 };
  game.economy.equippedWeapon = 'pistol';
  game.economy.weapons = { pistol: { owned: true, mag: 12, reserve: 36 } };
  game.audio.footstep = () => {};
  game.audio.jump = () => {};
  const realPlayer = new Player(game);
  t.after(() => realPlayer.model.dispose());
  realPlayer.teleport(0, 0);
  realPlayer.crouch = true;
  game.player = realPlayer;

  game.police.setWanted(3);
  const cop = game.police.spawnCopAt(0, 6, 'police');
  assert.ok(cop);

  game.state = 'dead';
  game.deathKind = 'busted';
  realPlayer.update(1 / 60, null);
  game.police.updateCop(cop, 1 / 60, 0);

  assert.equal(realPlayer.animationState.armsUp, true);
  assert.equal(realPlayer.animationState.crouch, false);
  assert.equal(cop.state, 'arrest');
  assert.equal(cop.aimPose, true);
});
