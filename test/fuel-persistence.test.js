import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal localStorage polyfill for Node test environment before importing SaveSystem
const memStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
  setItem: (k, v) => { memStore.set(k, String(v)); },
  removeItem: (k) => { memStore.delete(k); },
  clear: () => { memStore.clear(); },
};

const { Economy } = await import('../src/economy/Economy.js');
const { SaveSystem } = await import('../src/economy/SaveSystem.js');
const { VehicleManager } = await import('../src/vehicles/VehicleManager.js');

function makeMockVehicleManager(economy) {
  const vm = Object.create(VehicleManager.prototype);
  vm.list = [];
  vm.game = {
    economy,
    layout: {
      specials: {
        garage: { slots: [{ x: 10, z: 20, yaw: 0 }] },
      },
    },
  };
  vm.create = (type, color, role) => {
    const fuelMax = 55;
    const v = {
      id: vm.list.length + 1,
      type: { id: type, name: type },
      color,
      role,
      active: true,
      wrecked: false,
      maxHealth: 100,
      health: 100,
      x: 0,
      z: 0,
      yaw: 0,
      drivetrain: { fuel: fuelMax, fuelMax, outOfFuel: false },
      get fuelPct() { return Math.max(0, Math.min(1, this.drivetrain.fuel / this.drivetrain.fuelMax)); },
      get outOfFuel() { return this.drivetrain.outOfFuel; },
      refuel(amount = null) {
        this.drivetrain.fuel = amount == null ? this.drivetrain.fuelMax : Math.min(this.drivetrain.fuelMax, this.drivetrain.fuel + amount);
        this.drivetrain.outOfFuel = this.drivetrain.fuel <= 0.001;
        if (this.owned) this.owned.fuel = this.fuelPct;
      },
      applyDamageTint() {},
      place(x, z, yaw) { this.x = x; this.z = z; this.yaw = yaw; },
      body: { sleep() {} },
    };
    vm.list.push(v);
    return v;
  };
  return vm;
}

test('Economy + SaveSystem + VehicleManager round-trip full, 23%, 1%, and empty (0%) fuel tanks', () => {
  SaveSystem.clear(1);
  const eco = new Economy();
  eco.reset('kai');
  const vm = makeMockVehicleManager(eco);

  const levels = [1, 0.23, 0.01, 0];
  eco.vehicles = levels.map((fuel, idx) => ({
    uid: idx + 1,
    type: 'sedan',
    color: 0xc0392b,
    health: 100,
    x: 10 + idx * 4,
    z: 20,
    yaw: 0,
    destroyed: false,
    fuel,
  }));

  for (const rec of eco.vehicles) vm.spawnOwned(rec);
  vm.syncOwnedRecords();

  const saved = SaveSystem.save({ economy: eco.toJSON() }, 1);
  assert.equal(saved, true);

  // Export -> clear -> import -> load (simulates quit, continue, and slot export/import)
  const exported = SaveSystem.exportSlot(1);
  assert.ok(exported);
  SaveSystem.clear(1);
  const imported = SaveSystem.importSlot(exported, 2);
  assert.equal(imported.ok, true);

  const loadedSave = SaveSystem.load(2);
  const eco2 = new Economy();
  eco2.fromJSON(loadedSave.economy);
  const vm2 = makeMockVehicleManager(eco2);
  const spawned = eco2.vehicles.map((rec) => vm2.spawnOwned(rec));

  assert.ok(Math.abs(spawned[0].fuelPct - 1.0) < 1e-6);
  assert.equal(spawned[0].outOfFuel, false);

  assert.ok(Math.abs(spawned[1].fuelPct - 0.23) < 1e-6);
  assert.equal(spawned[1].outOfFuel, false);

  assert.ok(Math.abs(spawned[2].fuelPct - 0.01) < 1e-6);
  assert.equal(spawned[2].outOfFuel, false);

  assert.equal(spawned[3].fuelPct, 0);
  assert.equal(spawned[3].drivetrain.fuel, 0);
  assert.equal(spawned[3].outOfFuel, true);
});

test('Old save records without fuel field still load with a full tank', () => {
  const eco = new Economy();
  eco.fromJSON({
    driver: 'mira',
    cash: 900,
    vehicles: [{ uid: 1, type: 'sedan', color: 0x224488, health: 85, x: 5, z: 6, yaw: 0, destroyed: false }],
  });

  const vm = makeMockVehicleManager(eco);
  const v = vm.spawnOwned(eco.vehicles[0]);
  assert.equal(v.fuelPct, 1);
  assert.equal(v.outOfFuel, false);
});
