import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Economy } from '../src/economy/Economy.js';
import { getShop } from '../src/economy/Shops.js';
import { CharacterModel } from '../src/player/CharacterModel.js';
import { ARMY_OUTFIT, SWAT_OUTFIT } from '../src/player/CharacterRig.js';

test('Urban Threads previews and saves separate uniform pieces on either driver', () => {
  for (const driver of ['kai', 'mira']) {
    const economy = new Economy();
    economy.reset(driver);
    const original = { ...economy.equipped };
    function wear(id) {
      const item = getShop({ economy }, 'clothes').tabs.flatMap(t => t.items).find(c => c.id === id);
      assert.equal(item.run().ok, true);
      assert.deepEqual(economy.outfit, item.preview.outfit);
    }
    for (const [uniform, ids] of [
      [SWAT_OUTFIT, ['top_swat', 'hat_swat', 'pants_swat', 'shoes_black']],
      [ARMY_OUTFIT, ['top_army', 'hat_army', 'pants_camo', 'shoes_army']],
    ]) {
      for (const id of ids) wear(id);
      const saved = new Economy();
      saved.fromJSON(JSON.parse(JSON.stringify(economy)));
      assert.deepEqual(saved.outfit, economy.outfit);
      for (const key of ['style', 'hat', 'hatColor', 'shirt', 'pants', 'backpack']) {
        assert.equal(saved.outfit[key], uniform[key]);
      }
      assert.equal(saved.outfit.cargo, uniform.style);
      assert.equal(saved.outfit.boots, true);
    }
    for (const id of Object.values(original)) wear(id);
    assert.deepEqual(economy.outfit, economy.previewDriver(driver));
  }
});

test('SWAT and army weapons follow the hand and aim forward when the model is reused', () => {
  const vertex = new THREE.MeshStandardMaterial();
  const model = new CharacterModel({ mat: { vertex } });
  for (const [uniform, weapon] of [[SWAT_OUTFIT, 'smg'], [ARMY_OUTFIT, 'rifle']]) {
    model.setOutfit(uniform);
    model.setWeapon(weapon);
    for (let i = 0; i < 60; i++) model.update(1 / 60, { aim: true, attack: -1 });
    model.group.updateMatrixWorld(true);
    assert.ok(model.weaponMesh.geometry.attributes.position.count > 0);
    const aim = new THREE.Vector3(0, -1, 0).transformDirection(model.weaponMesh.matrixWorld);
    assert.ok(aim.z > 0.98);
  }
  model.setWeapon('pistol');
  model.update(1 / 60, { aim: true, attack: -1 });
  assert.equal(model.weaponMesh.quaternion.w, 1);
  model.dispose();
  vertex.dispose();
});
