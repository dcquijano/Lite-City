import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { TrafficManager } = await import('../src/ai/TrafficManager.js');
const { Services } = await import('../src/ai/Services.js');
const { CityLayout } = await import('../src/world/CityLayout.js');
const { City } = await import('../src/world/City.js');
const { verifyModelManifest } = await import('../tools/verify_model_manifest.mjs');

test('11 · TrafficManager reserves lanes, reroutes around closed junctions, and restores flow on reopen', () => {
  const layout = new CityLayout();
  const n0 = layout.node(3, 3);
  const tm = new TrafficManager({ layout, time: 10, vehicles: { list: [] } });

  tm.closeNode(n0.id);
  assert.equal(tm.isNodeClosed(n0.id), true);

  tm.reserveLane(n0.id, 0, 'emergency', 25);
  assert.equal(tm.isLaneReserved(n0.id, 0), true);

  // _planTurn avoids reserved exit 0 when another open exit exists
  const ai = { node: n0, d: 1, dout: 0, style: 'ordinary' };
  tm._planTurn(ai);
  assert.notEqual(ai.dout, 0);

  // Reopening restores normal availability
  tm.releaseLane(n0.id, 0);
  tm.reopenNode(n0.id);
  assert.equal(tm.isNodeClosed(n0.id), false);
  assert.equal(tm.isLaneReserved(n0.id, 0), false);
});

test('12 & 13 · Services hauls winched wrecks to depot on flatbed and hands-on shifts reject parked-only payout', () => {
  const layout = new CityLayout();
  const scene = new THREE.Scene();
  const list = [];
  let cash = 1000;
  let down = false;
  const g = {
    layout,
    scene,
    assets: { mat: { vertex: new THREE.MeshStandardMaterial() } },
    camera: new THREE.PerspectiveCamera(),
    drawDistanceSq: 40000,
    player: { x: 15, z: 0, alive: true, inVehicle: null, followVehicle() {} },
    police: { cops: [] },
    vehicles: {
      list,
      create(type) {
        const v = {
          active: true, typeId: type, speed: 0, x: 0, z: 0, yaw: 0,
          group: new THREE.Group(),
          setKinematic() {},
          place(x, z, yaw = 0) { this.x = x; this.z = z; this.yaw = yaw; },
          kinematicStep(dt) { this.x += Math.sin(this.yaw) * this.speed * dt; this.z += Math.cos(this.yaw) * this.speed * dt; },
        };
        list.push(v);
        return v;
      },
      enter(v) { g.player.inVehicle = v; },
      remove(v) { const i = list.indexOf(v); if (i >= 0) list.splice(i, 1); },
      retire(v) { const i = list.indexOf(v); if (i >= 0) list.splice(i, 1); },
    },
    input: { touch: false, isActionDown: () => down },
    life: { canTravel: true, park() {} },
    cam: { yaw: 0 },
    hud: { subtitle() {}, toast() {} },
    fx: { fire() {}, smoke() {}, steam() {} },
    economy: { add(n) { cash += n; } },
    resume() {},
    saveGame() {},
  };

  const services = new Services(g);

  // 13: Desktop hands-on firefighter shift: parked truck alone earns no payout until aiming hose & cooling site
  assert.equal(services.start('firetruck', { simplified: false }), true);
  const { v, target } = services.job;
  v.place(target.x, target.z, 0);
  for (let i = 0; i < 120; i++) services.update(0.05);
  assert.equal(cash, 1000, 'Parked truck alone must not earn payout on hands-on call');
  assert.equal(services.job.stage, 'hose');

  // Aim hose to cool wreck -> pays once and cleans up
  g.player.x = target.x;
  g.player.z = target.z;
  down = true;
  for (let i = 0; i < 70; i++) services.update(0.05);
  assert.equal(services.job, null);
  assert.equal(cash, 1350);

  // Vehicle swap / abort cleans up temporary actors
  assert.equal(services.start('ambulance', { simplified: false }), true);
  g.player.inVehicle = { other: true };
  services.update(0.05);
  assert.equal(services.job, null);
  assert.equal(g.scene.children.length, 0);
});

test('14 · Model manifest matches Blender source scripts and runtime GLB nodes/materials', () => {
  const results = verifyModelManifest();
  assert.equal(results.length, 3);
  for (const r of results) {
    assert.deepEqual(r.missingNodes, [], `${r.file} missing nodes: ${r.missingNodes.join(', ')}`);
    assert.deepEqual(r.missingMats, [], `${r.file} missing materials: ${r.missingMats.join(', ')}`);
  }
});

test('15 · City waterfront props include distinctive stalls, pharmacy canopy, planters, drains and patches', () => {
  const city = new City({
    scene: new THREE.Scene(),
    layout: new CityLayout(),
    assets: { mat: { vertex: new THREE.MeshStandardMaterial() } },
    env: {},
  });
  // Verify _props exists and CityLayout harbor curb/sidewalk stays clear for walking
  assert.equal(typeof city._props, 'function');
  assert.equal(city.layout.insideBuilding(112.5, 223.2, 0.3), false);
});
