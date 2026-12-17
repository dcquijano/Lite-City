import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PhysicsWorld } from '../src/physics/PhysicsWorld.js';
import { GeoBuilder } from '../src/utils/GeoBuilder.js';
import { Player } from '../src/player/Player.js';
import { CityLayout } from '../src/world/CityLayout.js';
import { BYWAYS, shoreAt } from '../src/world/CoastRoad.js';
import { bedDepth, buildTerrain, SWIM_DEPTH } from '../src/world/Waterways.js';

globalThis.localStorage = { getItem: () => null };
const { Vehicle } = await import('../src/vehicles/Vehicle.js');
const layout = new CityLayout();

test('river, lagoons and sea deepen away from shore while decks stay dry', () => {
  const depth = (x,z) => layout.waterDepthAt(x,z);
  assert.ok(depth(-514,0) > 0 && depth(-514,0) < SWIM_DEPTH);
  assert.ok(depth(-501,0) > 7);
  assert.ok(depth(518,0) > 7 && depth(514,-240) > 7);
  const shore = shoreAt(80);
  assert.ok(depth(80,shore+3) < SWIM_DEPTH);
  assert.ok(depth(80,shore+10) > SWIM_DEPTH);
  assert.ok(depth(80,shore+50) > 20);
  assert.ok(depth(-500,shoreAt(-500)) > SWIM_DEPTH);
  for (const path of BYWAYS) for (const p of path) assert.equal(depth(p.x,p.z),0);
  for (const [x,z] of [[0,290],[118,282],[192,272],[-500,221]]) {
    assert.equal(depth(x,z),0);
    assert.ok(layout.groundY(x,z) > 0);
  }
});

test('real terrain, wading, swimming, resting and climbing ashore', async t => {
  const physics = await PhysicsWorld.create();
  t.after(() => physics.dispose());
  const builders = [new GeoBuilder(),new GeoBuilder(),new GeoBuilder()];
  buildTerrain(...builders);
  physics.addTerrain(builders);
  const game = {
    physics, layout, time:0, scene:new THREE.Scene(),
    assets:{mat:{vertex:new THREE.MeshBasicMaterial()}},
    cam:{yaw:0,pitch:0}, combat:{currentWeapon:{type:'ranged'}},
    fx:{waterSplash(){}}, audio:{footstep(){},jump(){}},
  };
  const player = new Player(game);
  t.after(() => player.model.dispose());
  const advance = (frames,ctl) => {
    for(let i=0;i<frames;i++) {
      physics.update(1/60);
      game.time += 1/60;
      player.update(1/60,ctl);
    }
  };
  physics.update(1/60);
  for (const [x,z] of [[-501,0],[518,0],[200,320]]) {
    const hit=physics.raycast(x,5,z,0,-1,0,50);
    assert.ok(Math.abs(hit.t-5-bedDepth(x,z)) < .5);
  }
  const shore=shoreAt(-70);
  player.teleport(-70,shore-2);
  player.model.setWeapon('pistol');
  advance(60,{fwd:true});
  assert.ok(player.grounded && player.y<0 && !player.swimming);
  advance(160,{fwd:true});
  assert.ok(player.swimming && !player.grounded);
  assert.equal(player.model.curState,'swim');
  assert.equal(player.model.weaponMesh.visible,false);
  advance(90,{aim:true,jump:true,crouchToggle:true});
  assert.equal(player.model.curState,'tread');
  assert.ok(!player.crouch && !player.aiming && Math.abs(player.y+SWIM_DEPTH)<.001);
  advance(310,{back:true});
  assert.ok(player.z<shore && player.grounded && !player.swimming);
  assert.equal(player.model.weaponMesh.visible,true);
  player.teleport(-501,0);
  assert.ok(player.swimming);
  game.cam.yaw=Math.PI/2;
  advance(460,{fwd:true});
  assert.ok(player.x > -487 && player.grounded && !player.swimming);
});

test('flooded cars release their driver and lose their surface collider without exploding', () => {
  const v=Object.create(Vehicle.prototype);
  let exits=0, wrecks=0;
  Object.assign(v, {
    active:true, driver:'player', x:-501, z:0, owned:{}, health:80,
    body:{setEnabled(enabled){this.enabled=enabled;}},
    game:{
      layout, fx:{waterSplash(){}},
      vehicles:{ejectPlayer(car,hard){assert.equal(car,v);assert.equal(hard,false);exits++;}},
      events:{emit(type,car,source){assert.equal(type,'vehicleWrecked');assert.equal(source,'water');wrecks++;}},
    },
  });
  v.prePhysics(1/60);
  v.prePhysics(1/60);
  assert.equal(exits,1);
  assert.equal(wrecks,1);
  assert.ok(v.wrecked && v.owned.destroyed && !v.body.enabled);
});
