import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

if (!globalThis.document) {
  globalThis.document = {
    createElement: () => ({ style: {}, append() {}, remove() {}, textContent: '' }),
    body: { append() {} },
  };
}

const { Excursions, MARINA_BERTHS, sampleWaterSurface } = await import('../src/world/Excursions.js');
const { CityLayout } = await import('../src/world/CityLayout.js');

function makeMarinaGame() {
  const layout = new CityLayout();
  const scene = new THREE.Scene();
  const player = {
    x: layout.beach.marinaPier.x,
    z: 284,
    yaw: Math.PI,
    visible: true,
    inVehicle: null,
    model: { outfit: { skin: 0xb97d59, hair: 0x281c1b, shirt: 0x4a6b2f, pants: 0x2f4d80, shoes: 0x1c1c1c, hat: 'none', style: 'tee', hairStyle: 'quiff' } },
    setVisible(v) { this.visible = v; },
    teleport(x, z, yaw) { this.x = x; this.z = z; this.yaw = yaw; },
  };
  const game = {
    layout,
    scene,
    time: 12.5,
    state: 'playing',
    player,
    assets: { mat: { vertex: new THREE.MeshStandardMaterial() } },
    input: { touch: false, isActionDown: () => false },
    life: { canTravel: true, park() {} },
    hud: { hide() {}, show() {}, toast() {} },
    cam: { snap: false },
    camera: new THREE.PerspectiveCamera(),
    city: { update() {} },
    env: { update() {}, stormF: 0 },
    fx: { update() {}, spray() {}, waterSplash() {} },
    economy: { spend: () => true },
  };
  return { game, layout, player };
}

test('Marina berths are reachable in deep water and waveHeight matches visible water equation', () => {
  const { game, layout } = makeMarinaGame();
  const ex = new Excursions(game);

  for (const id of ['boat', 'ski']) {
    const b = MARINA_BERTHS[id];
    const depth = layout.waterDepthAt(b.x, b.z);
    assert.ok(depth > 1.2, `${id} berth depth (${depth}) must be navigable water`);
    const expected = 0.09 + Math.sin(b.x * 0.11 + 12.5 * 1.45) * Math.cos(b.z * 0.09 + 12.5 * 1.1) * 0.065 * Math.min(1, depth / 8);
    assert.ok(Math.abs(ex.waveHeight(b.x, b.z, 12.5) - expected) < 1e-6);
    assert.ok(Math.abs(sampleWaterSurface(b.x, b.z, 12.5, depth) - expected) < 1e-6);
  }
});

test('Player can board moored boat from pier, cross the bay, disembark to swim, re-board, and return rental repeatedly', () => {
  const { game, layout, player } = makeMarinaGame();
  const ex = new Excursions(game);

  // Reachable from marinaPier
  const near = ex.nearestBoardable(player);
  assert.ok(near);
  assert.equal(ex.boardCraft(near.id), true);
  assert.equal(ex.active, near.id);

  // Cross the bay away from the pier
  ex.body.position.set(165, 0, 320);
  ex.yaw = 0.4;

  // Disembark in open water -> player lands beside hull in water (no teleport back to pier)
  assert.equal(ex.disembark(), true);
  assert.equal(ex.active, null);
  assert.ok(Math.hypot(player.x - 165, player.z - 320) < 4);
  assert.ok(layout.waterDepthAt(player.x, player.z) > 1);

  // Swim back and climb aboard again at the anchored bay location
  const reboardTarget = ex.nearestBoardable(player);
  assert.equal(reboardTarget?.id, near.id);
  assert.equal(ex.boardCraft(reboardTarget.id), true);
  assert.ok(Math.hypot(ex.body.position.x - 165, ex.body.position.z - 320) < 4);

  // Repeated returnRental resets craft to Marina berth and places player safely on marinaPier
  assert.equal(ex.returnRental(), true);
  assert.equal(ex.active, null);
  assert.equal(player.x, layout.beach.marinaPier.x);
  assert.equal(ex.mooredCraft.get(near.id).x, MARINA_BERTHS[near.id].x);

  // Second rental & return cycle still works cleanly
  assert.equal(ex.boardCraft('ski'), true);
  assert.equal(ex.returnRental(), true);
  assert.equal(ex.active, null);
});

test('Grounded boat recovery moves craft from shallow shore back into navigable deep water', () => {
  const { game, layout } = makeMarinaGame();
  const ex = new Excursions(game);
  assert.equal(ex.boardCraft('boat'), true);

  // Ground boat on shallow shoreline just south of SHORE_Z
  ex.body.position.set(100, 0, 268.2);
  assert.equal(ex.isCraftGrounded(), true);
  assert.equal(ex.recoverCraft(), true);
  assert.ok(layout.waterDepthAt(ex.body.position.x, ex.body.position.z) > 1.5);
});
