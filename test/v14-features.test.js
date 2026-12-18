import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CheatBuffer } from '../src/core/Cheats.js';
import {
  PAINT_SWATCHES, applyPerformanceSpec, normalizeUpgrades, spoilerGeometry, supportsSpoiler,
} from '../src/vehicles/Customization.js';
import { VEHICLE_TYPES } from '../src/vehicles/VehicleTypes.js';
import { Assets } from '../src/core/Assets.js';
import { PhysicsWorld } from '../src/physics/PhysicsWorld.js';
import { CityLayout } from '../src/world/CityLayout.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
    _raw: map,
  };
}

globalThis.localStorage = makeMemoryStorage();
const { SaveSystem, backupKey, slotKey } = await import('../src/economy/SaveSystem.js');
const { Economy } = await import('../src/economy/Economy.js');
const { getShop, repairCost } = await import('../src/economy/Shops.js');
const { VehicleManager } = await import('../src/vehicles/VehicleManager.js');

test('CheatBuffer detects live keyboard cheat typing, enforces timeout, and resets after matching', () => {
  const buf = new CheatBuffer(2000);
  let t = 1000;
  let matched = null;
  for (const ch of 'hesoyam') {
    matched = buf.push(ch, t);
    t += 120;
  }
  assert.equal(matched, 'HESOYAM');
  assert.equal(buf.buffer, '');

  // Also recognizes KeyboardEvent.code (`Key*`) and ignores non-letters.
  assert.equal(buf.push('ShiftLeft', t), null);
  for (const code of ['KeyA', 'KeyR', 'KeyM', 'KeyY']) {
    matched = buf.push(code, t);
    t += 100;
  }
  assert.equal(matched, 'ARMY');

  // Timeout clears stale keystrokes so normal WASD driving cannot accidentally stitch a code.
  buf.push('G', 10_000);
  buf.push('U', 10_100);
  buf.push('N', 10_200);
  assert.equal(buf.push('S', 13_000), null);
});

test('multi-slot SaveSystem preserves slot 1 legacy key, creates automatic backups, recovers corruption, and imports/exports JSON', () => {
  globalThis.localStorage.clear();
  SaveSystem.setActiveSlot(1);
  assert.equal(slotKey(1), 'litecity.save.v1');
  assert.equal(SaveSystem.save({ economy: { cash: 1500 } }, 1), true);
  assert.equal(SaveSystem.save({ economy: { cash: 4200 } }, 1), true);

  // Automatic backup holds previous save (1500); corrupting primary recovers it transparently.
  assert.ok(globalThis.localStorage.getItem(backupKey(1)));
  globalThis.localStorage.setItem(slotKey(1), '{broken-json');
  const recovered = SaveSystem.load(1);
  assert.equal(recovered.economy.cash, 1500);

  // Slots 2 and 3 are independent from slot 1.
  SaveSystem.setActiveSlot(2);
  assert.equal(SaveSystem.has(2), false);
  assert.equal(SaveSystem.save({ economy: { cash: 9999 } }, 2), true);
  assert.equal(SaveSystem.info(2).cash, 9999);
  assert.equal(SaveSystem.info(1).cash, 1500);
  assert.equal(SaveSystem.listSlots().filter((s) => s.info).length, 2);

  // Export from slot 2 and import into slot 3; reject invalid JSON.
  const exported = SaveSystem.exportSlot(2);
  assert.ok(exported);
  assert.equal(SaveSystem.importSlot('not json', 3).ok, false);
  assert.equal(SaveSystem.importSlot(JSON.stringify({ v: 99 }), 3).ok, false);
  const imported = SaveSystem.importSlot(exported, 3);
  assert.equal(imported.ok, true);
  assert.equal(SaveSystem.info(3).cash, 9999);

  SaveSystem.clear(3);
  assert.equal(SaveSystem.has(3), false);
  SaveSystem.setActiveSlot(1);
});

test('flat tires are repairable at 100% hull health and car customization upgrades affect geometry, physics, spike immunity, and saves', async (t) => {
  const physics = await PhysicsWorld.create();
  const layout = new CityLayout();
  const assets = new Assets();
  assets.mat.vertex = new THREE.MeshStandardMaterial();
  assets.mat.carGlass = new THREE.MeshBasicMaterial();
  assets.mat.plate = new THREE.MeshBasicMaterial();
  const economy = new Economy();
  economy.add(25000);
  const game = {
    time: 5, scene: new THREE.Scene(), layout, physics, assets, economy,
    player: { x: layout.specials.garage.marker.x, z: layout.specials.garage.marker.z, inVehicle: null },
    fx: { sparks() {} }, env: { wetF: 0 },
  };
  const vehicles = new VehicleManager(game);
  game.vehicles = vehicles;
  const car = vehicles.spawnOwned(economy.vehicles[0]);
  car.place(layout.specials.garage.marker.x + 2, layout.specials.garage.marker.z, 0);
  t.after(() => {
    for (const v of vehicles.list) v.dispose();
    assets.mat.vertex.dispose();
    assets.mat.carGlass.dispose();
    assets.mat.plate.dispose();
    physics.dispose();
  });

  // 1) Flat tires at 100% hull health must be repairable in the garage.
  assert.equal(car.healthPct, 1);
  assert.equal(car.puncture(2), true);
  assert.equal(car.flat, 2);
  assert.ok(repairCost(car) >= 40);
  const garageBefore = getShop(game, 'garage');
  const repairTab = garageBefore.tabs.find((tab) => tab.id === 'repair');
  assert.equal(repairTab.items[0].disabled, false);
  assert.match(repairTab.items[0].desc, /2 flat tires/i);
  assert.equal(repairTab.items[0].run().ok, true);
  assert.equal(car.flat, 0);

  // 2) Customization tab: repaint, engine Stage 1+2, brakes, run-flat tires, spoiler, rims.
  const customTab = () => getShop(game, 'garage').tabs.find((tab) => tab.id === 'custom').items;
  const findItem = (id) => customTab().find((i) => i.id === id);

  const newColor = PAINT_SWATCHES.find((c) => c !== car.color);
  assert.equal(findItem('cust_paint').run(PAINT_SWATCHES.indexOf(newColor)).ok, true);
  assert.equal(car.color, newColor);

  assert.equal(findItem('cust_engine').run().ok, true);
  assert.equal(findItem('cust_engine').run().ok, true);
  assert.equal(car.upgrades.engine, 2);
  assert.equal(findItem('cust_engine').disabled, true);

  assert.equal(findItem('cust_brakes').run().ok, true);
  assert.equal(findItem('cust_tires').run().ok, true);
  assert.equal(findItem('cust_spoiler').run().ok, true);
  assert.ok(car.spoilerMesh, 'street spoiler mesh should be mounted');
  assert.equal(findItem('cust_rims').run().ok, true);
  assert.ok(car.rimCaps.length === car.wheels.length, 'custom rim caps should mount on all wheels');

  // Tuned performance increases top speed/brakes without mutating VEHICLE_TYPES.
  const baseMax = VEHICLE_TYPES.sedan.maxSpeed;
  const tuned = applyPerformanceSpec({}, VEHICLE_TYPES.sedan, car.upgrades);
  assert.ok(tuned.maxSpeed > baseMax * 1.19);
  assert.equal(VEHICLE_TYPES.sedan.maxSpeed, baseMax);

  // Run-flat tires prevent spike strip punctures.
  game.time += 5;
  assert.equal(car.puncture(2), false);
  assert.equal(car.flat, 0);

  // Upgrades and paint survive Economy JSON serialization and respawn.
  vehicles.syncOwnedRecords();
  const saved = economy.toJSON();
  const eco2 = new Economy();
  eco2.fromJSON(saved);
  assert.equal(eco2.vehicles[0].color, newColor);
  assert.deepEqual(normalizeUpgrades(eco2.vehicles[0].upgrades), car.upgrades);

  // Bikes and tanks do not support trunk spoilers.
  assert.equal(supportsSpoiler(VEHICLE_TYPES.motorcycle), false);
  assert.equal(supportsSpoiler(VEHICLE_TYPES.tank), false);
  assert.equal(spoilerGeometry(VEHICLE_TYPES.tank, 'gt'), null);
});
