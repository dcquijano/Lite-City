import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

if (!globalThis.document) {
  globalThis.document = {
    createElement: () => ({ style: {}, append() {}, remove() {}, textContent: '' }),
    body: { append() {} },
  };
}

const { Excursions } = await import('../src/world/Excursions.js');
const { CityLayout } = await import('../src/world/CityLayout.js');

function makeCafeGame() {
  const layout = new CityLayout();
  const scene = new THREE.Scene();
  const keysDown = new Set();
  const keysPressed = new Set();
  const player = {
    x: 0,
    z: 0,
    yaw: 0,
    visible: true,
    inVehicle: null,
    model: { outfit: { skin: 0xb97d59, hair: 0x281c1b, shirt: 0x4a6b2f, pants: 0x2f4d80, shoes: 0x1c1c1c, hat: 'none', style: 'tee', hairStyle: 'quiff' } },
    setVisible(v) { this.visible = v; },
    heal() {},
    teleport(x, z, yaw) { this.x = x; this.z = z; this.yaw = yaw; },
  };
  const game = {
    layout,
    scene,
    time: 10,
    state: 'playing',
    player,
    vehicles: { list: [] },
    assets: { mat: { vertex: new THREE.MeshStandardMaterial() } },
    input: {
      touch: false,
      isActionDown: (k) => keysDown.has(k),
      wasActionPressed: (k) => {
        const hit = keysPressed.has(k);
        keysPressed.delete(k);
        return hit;
      },
    },
    life: { canTravel: true, park() {}, change() {} },
    hud: { hide() {}, show() {}, toast() {} },
    audio: { cash() {} },
    cam: { snap: false },
    camera: new THREE.PerspectiveCamera(),
    city: { update() {} },
    env: { update() {}, stormF: 0 },
    fx: { update() {} },
    economy: { spend: () => true },
  };
  return { game, player, keysDown, keysPressed };
}

test('Waterfront cafe interior sits at street level behind its CityLayout door, enforces furniture collision, and walks back outside', () => {
  const { game, player, keysDown, keysPressed } = makeCafeGame();
  const ex = new Excursions(game);
  const ent = ex.entrances.cafe;
  assert.ok(ent, 'Expected a cafe street entrance from CityLayout');

  assert.equal(ex.start('cafe'), true);
  assert.equal(ex.active, 'cafe');
  assert.equal(ex.root.position.y, game.layout.groundY(ent.x, ent.z), 'Cafe interior must sit at street/sidewalk elevation, not y=220');
  assert.equal(ex.root.position.x, ent.x);

  // Furniture collision pushes avatar out of main counter box
  const blocked = ex.resolveCafeWalk(0, -2.0);
  assert.ok(blocked.z >= -1.25, `Expected counter collision to stop z (${blocked.z})`);

  // Place one coffee order near the counter
  ex.body.position.set(0, 0, -0.8);
  keysPressed.add('jump');
  ex.update(0.016);
  assert.ok(ex.cafeOrderCd > 0, 'Expected Space near counter to place a coffee order');

  // Blocked doorway keeps player inside when a vehicle sits across the entrance
  game.vehicles.list.push({ active: true, wrecked: false, x: ent.x, z: ent.z });
  ex.body.position.set(0, 0, 3.8);
  keysDown.add('forward');
  ex.update(0.1);
  assert.equal(ex.active, 'cafe', 'Blocked doorway should prevent walking straight into a parked car');

  // Clear doorway -> walking through door exits cleanly onto sidewalk at street level
  game.vehicles.list.length = 0;
  ex.body.position.set(0, 0, 3.8);
  ex.update(0.1);
  assert.equal(ex.active, null);
  assert.equal(player.x, ent.x);
  assert.equal(player.z, ent.z);
});
