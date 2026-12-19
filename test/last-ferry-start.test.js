import test from 'node:test';
import assert from 'node:assert/strict';
import { MissionSystem } from '../src/missions/MissionSystem.js';
import { CityLayout } from '../src/world/CityLayout.js';

function makeMockGame() {
  const layout = new CityLayout();
  const markers = [];
  const emitted = [];
  const game = {
    layout,
    waypoint: null,
    player: { x: 0, z: 0, alive: true, inVehicle: null },
    vehicles: { list: [] },
    police: { wanted: 0, setWanted() {} },
    services: { job: null },
    excursions: { active: null, owned: [] },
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
    ui: {
      showMissionFail() {},
    },
    audio: {
      checkpoint() {},
      error() {},
      missionComplete() {},
      missionFail() {},
    },
    events: {
      emit(name, payload) { emitted.push({ name, payload }); },
    },
    markers: {
      create(opts) {
        const m = { ...opts, hidden: false, remove() {} };
        markers.push(m);
        return m;
      },
      remove() {},
    },
    saveGame() {},
  };
  return { game, markers, emitted };
}

test('Last Ferry unlocks after Coastliner, starts at Marina dock, retries cleanly, preserves campaign order, and pays once per completion', () => {
  const { game } = makeMockGame();
  const ms = new MissionSystem(game);
  ms.init();

  const ferry = ms.def('lastferry');
  assert.ok(ferry);

  // 1. Locked before Coastliner 02 completes
  assert.equal(ms.isBonusUnlocked(ferry), false);
  game.player.x = ferry.start.x;
  game.player.z = ferry.start.z;
  assert.equal(ms.nearbyStart(), null);
  assert.equal(ms.start('lastferry'), false);

  // 2. Complete Coastliner 02 -> next campaign mission is the following main quest, and Last Ferry unlocks
  ms.progress['coastliner'] = { completed: true, best: 120, count: 1 };
  ms.setStartMarkersVisible(true);
  const campaignNextBefore = ms.next.id;
  assert.notEqual(campaignNextBefore, 'lastferry');
  assert.equal(ms.isBonusUnlocked(ferry), true);
  assert.equal(ms.nearbyStart()?.id, 'lastferry');

  // 3. Accept Last Ferry, fail it, and verify Retry (restart) works
  assert.equal(ms.start('lastferry'), true);
  assert.equal(ms.active.def.id, 'lastferry');
  ms.fail(ms.active, 'Time ran out');
  assert.equal(ms.active, null);

  ms.restart();
  assert.equal(ms.active?.def.id, 'lastferry');

  // 4. Complete Last Ferry once and guard against duplicate complete() calls paying twice
  const cashBefore = game.economy.cash;
  const activeRun = ms.active;
  ms.complete(activeRun);
  ms.complete(activeRun); // duplicate call must be a no-op
  assert.equal(game.economy.cash, cashBefore + ferry.reward);
  assert.equal(ms.prog('lastferry').completed, true);
  assert.equal(ms.prog('lastferry').count, 1);

  // 5. Campaign order preserved; next campaign mission stays the same
  assert.equal(ms.next.id, campaignNextBefore);

  // 6. Replay option after completion marks Marina dock + GPS waypoint without altering campaign next
  assert.equal(ms.selectReplay('lastferry'), true);
  assert.equal(game.waypoint.x, ferry.start.x);
  assert.equal(game.waypoint.z, ferry.start.z);
  assert.equal(ms.nearbyStart()?.id, 'lastferry');
  assert.equal(ms.next.id, campaignNextBefore);
});
