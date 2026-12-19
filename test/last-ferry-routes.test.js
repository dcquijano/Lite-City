import test from 'node:test';
import assert from 'node:assert/strict';
import { MissionSystem } from '../src/missions/MissionSystem.js';
import { CityLayout } from '../src/world/CityLayout.js';

function makeRouteGame() {
  const layout = new CityLayout();
  const game = {
    layout,
    time: 100,
    waypoint: null,
    player: { x: 105, z: 214.4, yaw: 0, alive: true, inVehicle: null, setVisible() {} },
    vehicles: { list: [] },
    police: { wanted: 0, setWanted() {} },
    services: { job: null },
    excursions: { active: null, owned: [] },
    city: { landmarks: { celebrate() {} } },
    economy: {
      cash: 1000,
      stats: { missionsDone: 0 },
      add(n) { this.cash += n; },
    },
    hud: {
      banner() {},
      subtitle() {},
      toast() {},
      setObjective() {},
    },
    ui: { showMissionFail() {} },
    audio: { checkpoint() {}, error() {}, missionComplete() {}, missionFail() {} },
    events: { emit() {} },
    markers: {
      create(opts) { return { ...opts, hidden: false, remove() {} }; },
      remove() {},
    },
    saveGame() {},
  };
  return game;
}

test('Last Ferry rejects ordinary cars on both bus and boat routes', () => {
  const game = makeRouteGame();
  const ms = new MissionSystem(game);
  ms.progress['coastliner'] = { completed: true, count: 1 };
  ms.init();

  assert.equal(ms.start('lastferry'), true);
  const run = ms.active;

  // Ordinary sedan at Coastliner pickup stop cannot board passengers
  game.player.inVehicle = { typeId: 'sedan', speed: 0, latSpeed: 0 };
  game.player.x = 105;
  game.player.z = 214.4;
  run.update(2.0);
  assert.equal(run.route, null);
  assert.equal(run.rescuedPassengers, 0);

  // Ordinary sedan at wet dock cannot board the mission boat
  game.player.x = 105;
  game.player.z = 268;
  run.update(1.0);
  assert.equal(run.route, null);
  assert.equal(run.inBoat, false);
});

test('Last Ferry Coastliner bus route counts passengers, resumes from checkpoint without duplication, and pays once', () => {
  const game = makeRouteGame();
  const ms = new MissionSystem(game);
  ms.progress['coastliner'] = { completed: true, count: 1 };
  ms.init();
  assert.equal(ms.start('lastferry'), true);

  // Board first 3 passengers in Coastliner bus at Marina Pier
  game.player.inVehicle = { typeId: 'bus', speed: 0, latSpeed: 0 };
  game.player.x = 105;
  game.player.z = 214.4;
  ms.active.update(1.6);

  assert.equal(ms.active.route, 'bus');
  assert.equal(ms.active.rescuedPassengers, 3);
  assert.equal(ms.active.remainingPassengers, 3);
  assert.equal(ms.checkpoint.route, 'bus');
  assert.deepEqual(ms.checkpoint.completedStopIds, ['marina_bus']);

  // Simulate failure, reload checkpoint, and retry
  ms.fail(ms.active, 'Simulated failure');
  ms.restart();
  assert.equal(ms.active.route, 'bus');
  assert.equal(ms.active.rescuedPassengers, 3);
  assert.equal(ms.active.remainingPassengers, 3);
  assert.equal(ms.active.targets.length, 1);
  assert.equal(ms.active.targets[0].id, 'bayside_bus');

  // Complete second pickup (Bayside Pier -> 6/6)
  game.player.x = -35;
  game.player.z = 214.4;
  ms.active.update(1.6);
  assert.equal(ms.active.rescuedPassengers, 6);
  assert.equal(ms.active.remainingPassengers, 0);
  assert.equal(ms.active.stage, 1);

  // Drop off at Harbor West Shelter and confirm on foot
  game.player.x = -175;
  game.player.z = 214.4;
  ms.active.update(1.6);
  assert.equal(ms.active.stage, 2);

  game.player.inVehicle = null;
  game.player.x = -175;
  game.player.z = 222;
  const cashBefore = game.economy.cash;
  ms.active.update(0.6);

  assert.equal(ms.active, null);
  assert.equal(ms.checkpoint, null);
  assert.ok(game.economy.cash >= cashBefore + 3200);
  assert.equal(ms.prog('lastferry').count, 1);
});

test('Last Ferry wet dock boat route boards mission boat, resumes checkpoint without duplicating passengers, and completes', () => {
  const game = makeRouteGame();
  const ms = new MissionSystem(game);
  ms.progress['coastliner'] = { completed: true, count: 1 };
  ms.init();
  assert.equal(ms.start('lastferry'), true);

  // Walk onto wet dock on foot to board the mission boat
  game.player.inVehicle = null;
  game.player.x = 105;
  game.player.z = 268;
  ms.active.update(0.1);
  assert.equal(ms.active.route, 'boat');
  assert.equal(ms.active.inBoat, true);

  // Rescue first 3 commuters at East Pier
  game.player.x = 140;
  game.player.z = 274;
  ms.active.update(1.3);
  assert.equal(ms.active.rescuedPassengers, 3);
  assert.equal(ms.active.remainingPassengers, 3);

  // Save/reload checkpoint simulation via JSON round-trip
  const savedCp = JSON.parse(JSON.stringify(ms.checkpoint));
  ms.abort(true);
  ms.checkpoint = savedCp;
  assert.equal(ms.start('lastferry'), true);
  assert.equal(ms.active.route, 'boat');
  assert.equal(ms.active.inBoat, true);
  assert.equal(ms.active.rescuedPassengers, 3);
  assert.equal(ms.active.targets.length, 1);
  assert.equal(ms.active.targets[0].id, 'bayside_boat');

  // Rescue remaining 3 commuters at Bayside Shoal
  game.player.x = -35;
  game.player.z = 274;
  ms.active.update(1.3);
  assert.equal(ms.active.stage, 1);
  assert.equal(ms.active.rescuedPassengers, 6);

  // Dock at Harbor West Pier (disembarks boat) and confirm on foot
  game.player.x = -175;
  game.player.z = 268;
  ms.active.update(1.3);
  assert.equal(ms.active.stage, 2);
  assert.equal(ms.active.inBoat, false);

  game.player.x = -175;
  game.player.z = 222;
  const cashBefore = game.economy.cash;
  ms.active.update(0.6);

  assert.equal(ms.active, null);
  assert.ok(game.economy.cash >= cashBefore + 3200);
});
