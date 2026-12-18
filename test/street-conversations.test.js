import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CityLayout } from '../src/world/CityLayout.js';
import { makeRng } from '../src/utils/math.js';

globalThis.localStorage = { getItem: () => null, setItem() {} };
const { PedestrianManager } = await import('../src/ai/PedestrianManager.js');
const { Pedestrian } = await import('../src/ai/Pedestrian.js');
const { settings } = await import('../src/core/Settings.js');
const layout = new CityLayout();

function sidewalk(t, full = false) {
  const random = Math.random;
  Math.random = makeRng(648);
  settings.applyPreset('medium');
  settings.set('pedDensity', 1);
  const lines = [];
  const game = {
    layout, time:0, drawDistanceSq:220 ** 2, canControl:true, scene:new THREE.Scene(),
    player:{alive:true, grounded:true, x:0, z:217.5, yaw:0},
    vehicles:{list:[]}, cam:{yaw:0}, camera:new THREE.PerspectiveCamera(62,16/9,.3,700),
    assets:{mat:{vertex:new THREE.MeshBasicMaterial({vertexColors:true})}},
    hud:{subtitle:line=>lines.push(line)}, physics:{lineOfSight:()=>true},
    env:{rainF:0}, police:{wanted:0}, combat:{attackT:-1,currentWeapon:{type:'ranged'}}, audio:{ok:false},
  };
  game.camera.position.set(0,2,215);
  game.camera.lookAt(0,1,222);
  game.camera.updateMatrixWorld();
  const crowd = new PedestrianManager(game);
  if (full) crowd.init();
  else {
    const ring = layout.rings.find(r => r.z0 === 218.3);
    for (const x of [0, 2]) {
      const p = new Pedestrian(game);
      crowd.pool.push(p);
      p.spawn(x,ring.z0);
      crowd.placeOnRing(p,ring,x-ring.x0,1);
      p.walkPace = 1.4;
    }
  }
  t.after(() => {
    Math.random = random;
    for (const p of crowd.pool) p.destroy();
    game.assets.mat.vertex.dispose();
  });
  function advance(frames) {
    for (let i=0; i<frames; i++) {
      game.time += .05;
      crowd.update(.05);
    }
  }
  return {game, crowd, lines, advance};
}

test('sidewalk partners face one another, take turns speaking and then walk on', t => {
  const {crowd, advance} = sidewalk(t);
  advance(15);
  const [a,b] = crowd.pool;
  assert.ok(a.conversation && a.conversation === b.conversation);
  assert.ok(Math.sin(a.yaw) > .95 && Math.sin(b.yaw) < -.95);
  const first = a.gesture === 'chat' ? a : b;
  const next = first === a ? b : a;
  assert.equal(first.model.curState, 'chat');
  assert.equal(next.model.curState, 'idle');
  advance(45);
  assert.equal(first.model.curState, 'idle');
  assert.equal(next.model.curState, 'chat');
  advance(100);
  assert.ok(!a.conversation && !b.conversation);
  assert.equal(a.state, 'walk');
  assert.equal(b.state, 'walk');
});

test('talking to a local breaks up their chat, greets the player and respects combat and proximity', t => {
  const {game, crowd, lines, advance} = sidewalk(t);
  advance(1);
  const [a,b] = crowd.pool;
  assert.equal(crowd.talkTarget(), a);
  assert.equal(crowd.talk(b), false);
  game.env.rainF = .9;
  assert.ok(crowd.talk(a));
  assert.equal(b.conversation, null);
  assert.equal(crowd.talk(a), false);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /umbrella|rain/);
  advance(12);
  assert.equal(a.model.curState, 'greet');
  advance(35);
  assert.equal(a.model.curState, 'chat');
  game.player.aiming = true;
  advance(1);
  assert.equal(a.state, 'cower');
  assert.ok(!a.conversation && a.armsUp);
  assert.equal(crowd.talkTarget(), null);
});

test('unsafe, unreachable and inactive pedestrians cannot be stopped by the player', t => {
  const {game, crowd, lines} = sidewalk(t);
  const [a,b] = crowd.pool;
  b.despawn();
  assert.equal(crowd.talkTarget(), a);
  for (const [obj, key, value] of [
    [game.player,'alive',false], [game.player,'inVehicle',{}], [game.player,'swimming',true],
    [game.player,'x',30], [game.player,'aiming',true], [game.combat,'attackT',0], [game.police,'wanted',1],
    [game.physics,'lineOfSight',()=>false], [a,'state','flee'], [a,'state','cross'], [a,'state','wait'],
    [a,'state','fight'], [a,'alive',false], [a,'active',false], [a,'role','cop'],
  ]) {
    const old = obj[key];
    obj[key] = value;
    assert.equal(crowd.talkTarget(), null, key);
    assert.equal(crowd.talk(a), false, key);
    obj[key] = old;
  }
  game.vehicles.list.push({ x:a.x,z:a.z,speed:12,active:true,distTo:()=>1.7 });
  assert.equal(crowd.talkTarget(), null);
  assert.equal(lines.length, 0);
});

test('an alarm or a pooled partner leaving immediately cancels a conversation', t => {
  const {crowd, advance} = sidewalk(t);
  const [a,b] = crowd.pool;
  advance(1);
  assert.ok(a.conversation);
  crowd.notify('gunshot', a.x, a.z, 8);
  assert.ok(!a.conversation && !b.conversation);
  assert.ok(['flee','cower'].includes(a.state));
  crowd.recycle(a);
  crowd.recycle(b);
  for (const p of [a,b]) {
    p.spawn(p.x,p.z);
    crowd.placeOnRing(p,p.ring,p.s,p.dir);
    p.walkPace = 1.4;
  }
  crowd.conversations.meet();
  assert.ok(a.conversation);
  crowd.recycle(a);
  assert.ok(!b.conversation && b.state === 'walk');
});

test('reserved casualties stay available while the crowd refills, then recycle past 140 metres', t => {
  const {game, crowd} = sidewalk(t,true);
  crowd.populate(true);
  const patient = crowd.active[0];
  Object.assign(patient, { alive:false, awaitingMedic:true, state:'dead', deadT:20 });
  crowd.populate(true);
  assert.ok(patient.active && !patient.alive);
  assert.equal(crowd.active.filter(p => p.alive).length, crowd.targetCount);
  settings.set('pedDensity',2);
  crowd.populate(true);
  assert.equal(crowd.active.length, crowd.pool.length);
  assert.ok(patient.active && !patient.alive);
  settings.set('pedDensity',0);
  game.player.x = patient.x + 139;
  game.player.z = patient.z;
  crowd.populate(true);
  assert.ok(patient.active);
  game.player.x += 2;
  crowd.populate(true);
  assert.ok(!patient.active);
});
