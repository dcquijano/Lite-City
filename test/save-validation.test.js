import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
  clear: () => { store.clear(); },
};

const { SaveSystem, slotKey, backupKey } = await import('../src/economy/SaveSystem.js');

test('SaveSystem accepts older valid v1 saves without fuel or checkpoint fields', () => {
  localStorage.clear();
  const olderGoodSave = JSON.stringify({
    v: 1,
    economy: {
      cash: 1850,
      vehicles: [{ uid: 1, type: 'sedan', color: 0xc0392b, health: 95, x: 10, z: 20, yaw: 0 }],
    },
    pos: { x: 10, z: 20, yaw: 0 },
    missions: { solara: { completed: true, count: 1 } },
  });

  const res = SaveSystem.importSlot(olderGoodSave, 1);
  assert.equal(res.ok, true);
  assert.equal(SaveSystem.load(1).economy.cash, 1850);
});

test('SaveSystem recovers good backup when primary save is damaged', () => {
  localStorage.clear();
  SaveSystem.save({ economy: { cash: 1200, vehicles: [{ uid: 1, type: 'sedan' }] } }, 1);
  SaveSystem.save({ economy: { cash: 3400, vehicles: [{ uid: 1, type: 'sedan' }] } }, 1);

  // Damage primary with unknown vehicle type
  localStorage.setItem(slotKey(1), JSON.stringify({
    v: 1,
    economy: { cash: 999999, vehicles: [{ uid: 1, type: 'broken_car' }] },
  }));

  const recovered = SaveSystem.load(1);
  assert.equal(recovered.economy.cash, 1200);
});

test('SaveSystem rejects unknown car types, missing missions, and out-of-range checkpoints while leaving primary and backup intact', () => {
  localStorage.clear();
  SaveSystem.save({ economy: { cash: 500, vehicles: [{ uid: 1, type: 'sedan' }] } }, 1);
  SaveSystem.save({ economy: { cash: 2500, vehicles: [{ uid: 1, type: 'sedan' }] } }, 1);

  const primaryBefore = localStorage.getItem(slotKey(1));
  const backupBefore = localStorage.getItem(backupKey(1));

  // 1. Unknown car type
  const badCar = SaveSystem.importSlot(JSON.stringify({
    v: 1,
    economy: { cash: 2000, vehicles: [{ uid: 1, type: 'spaceship' }] },
  }), 1);
  assert.equal(badCar.ok, false);
  assert.match(badCar.error, /Unknown vehicle type "spaceship"/);

  // 2. Missing/unknown mission ID
  const badMission = SaveSystem.importSlot(JSON.stringify({
    v: 1,
    economy: { cash: 2000, vehicles: [{ uid: 1, type: 'sedan' }] },
    missions: { nonexistent_mission: { completed: true } },
  }), 1);
  assert.equal(badMission.ok, false);
  assert.match(badMission.error, /Unknown mission "nonexistent_mission"/);

  // 3. Out-of-range checkpoint stage
  const badStage = SaveSystem.importSlot(JSON.stringify({
    v: 1,
    economy: { cash: 2000, vehicles: [{ uid: 1, type: 'sedan' }] },
    checkpoint: { id: 'lastferry', route: 'boat', stage: 99 },
  }), 1);
  assert.equal(badStage.ok, false);
  assert.match(badStage.error, /Checkpoint stage out of range/);

  // Both primary and backup remain untouched after failed imports
  assert.equal(localStorage.getItem(slotKey(1)), primaryBefore);
  assert.equal(localStorage.getItem(backupKey(1)), backupBefore);
});
