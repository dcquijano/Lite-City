import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CityLayout } from '../src/world/CityLayout.js';
import { makeRng } from '../src/utils/math.js';

globalThis.localStorage = { getItem: () => null, setItem() {} };
const { PedestrianManager } = await import('../src/ai/PedestrianManager.js');
const { settings } = await import('../src/core/Settings.js');
const { ThirdPersonCamera } = await import('../src/player/ThirdPersonCamera.js');
const { HARBOR } = await import('../src/world/HarborStart.js');

const layout = new CityLayout();

function street(t, quality) {
  const random = Math.random;
  Math.random = makeRng(918);
  settings.applyPreset(quality);
  settings.set('pedDensity', 1);
  const game = {
    layout, time:0, scene:new THREE.Scene(), player:{alive:true}, vehicles:{list:[]},
    camera:new THREE.PerspectiveCamera(62,16/9,.3,700), physics:{raycast:()=>null},
    assets:{mat:{vertex:new THREE.MeshBasicMaterial({vertexColors:true})}},
    audio:{ok:false}, env:{rainF:0}, drawDistanceSq:settings.get('drawDistance')**2,
  };
  const crowd = new PedestrianManager(game);
  game.cam = new ThirdPersonCamera(game, game.camera);
  t.after(() => {
    Math.random = random;
    for (const p of crowd.pool) p.destroy();
    game.assets.mat.vertex.dispose();
  });
  crowd.init();

  function drive(x,z,yaw,speed=0) {
    const car = {x,z,yaw,speed,yawRate:0,latSpeed:0,type:{size:[1.8,4.5],maxSpeed:45}};
    Object.assign(game.player,{x,z,yaw,inVehicle:car});
    game.cam.snap = true;
    game.cam.update(.05);
    game.camera.updateMatrixWorld();
  }

  function inSight(range) {
    const {x,z} = game.player;
    return crowd.active.filter(p => {
      if (!p.model.group.visible || !p.alive) return false;
      const dx=p.x-x, dz=p.z-z, distance=Math.hypot(dx,dz);
      if (distance > range) return false;
      const v = new THREE.Vector3(p.x,1,p.z).project(game.camera);
      if (Math.abs(v.x)>.97 || Math.abs(v.y)>.95 || Math.abs(v.z)>1) return false;
      for (let k=1; k<distance; k+=1.5) {
        if (layout.insideBuilding(x+dx*k/distance,z+dz*k/distance)) return false;
      }
      return true;
    }).length;
  }
  return {game,crowd,drive,inSight};
}

test('harbor starts show a nearby crowd on low quality, even before the camera snaps to the car', t => {
  const {game,crowd,drive,inSight} = street(t,'low');
  drive(HARBOR.x,HARBOR.z,HARBOR.yaw);
  game.cam.yaw=0;
  for (let i=0; i<12; i++) {
    for (const p of crowd.active) p.despawn();
    crowd.populate(true);
    assert.equal(crowd.active.length,34);
    assert.ok(inSight(35)>=5);
    for (const p of crowd.active) {
      assert.ok(!layout.onRoad(p.x,p.z) && !layout.inWater(p.x,p.z));
      assert.ok(!layout.insideBuilding(p.x,p.z));
      assert.ok(crowd.active.every(q => q===p || Math.hypot(q.x-p.x,q.z-p.z)>1.4));
    }
  }
  for (const p of crowd.active) p.despawn();
  settings.set('pedDensity',0);
  crowd.populate(true);
  assert.equal(crowd.active.length,0);
});

test('street crowds keep up with a drive and refill immediately after waterfront travel', t => {
  const {game,crowd,drive,inSight} = street(t,'medium');
  drive(0,-340,0,22);
  crowd.populate(true);
  assert.equal(crowd.active.length,48);
  let visible=0;
  for (let i=0; i<150; i++) {
    drive(0,-340+1.1*i,0,22);
    game.time+=.05;
    crowd.update(.05);
    visible+=inSight(55);
  }
  assert.ok(visible/150 >= 6);
  for (const [x,z] of [[-355,243],[315,245],[-265,245]]) {
    drive(x,z,0);
    crowd.update(.05);
    assert.ok(inSight(35)>=4);
    assert.ok(crowd.active.some(p => p.z>228 && Math.hypot(p.x-x,p.z-z)<25));
  }
});

test('two-way walkers keep separate lanes and new waterfront paths stay dry', t => {
  const {crowd}=street(t,'high');
  assert.equal(crowd.targetCount,60);
  const [a,b]=crowd.pool;
  const r=layout.rings[0];
  crowd.placeOnRing(a,r,12,1);
  crowd.placeOnRing(b,r,12,-1);
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>.7);
  for (const ring of layout.rings.filter(r=>!r.block)) {
    for(let s=0;s<ring.P;s+=.5) {
      for (const dir of [-1,1]) {
        a.ring=ring; a.s=s; a.dir=dir;
        crowd.positionWalker(a);
        assert.ok(!layout.inWater(a.x,a.z) && !layout.onRoad(a.x,a.z));
      }
    }
  }
});

test('civilian gestures follow street activity and yield to a hit, fear and movement', t => {
  const {game, crowd, drive} = street(t,'medium');
  drive(HARBOR.x, HARBOR.z, HARBOR.yaw);
  const p = crowd.pool[0];
  p.spawn(HARBOR.x, HARBOR.z - 5);
  const model = p.model;
  const tick = () => p.animate(.05, game.camera.position, game.drawDistanceSq);
  const simulate = frames => { for (let i=0; i<frames; i++) tick(); };
  p.state = 'wait';
  simulate(12);
  assert.equal(model.curState, 'lookBothWays');
  assert.ok(model.headBone.rotation.y > .5);
  simulate(28);
  assert.ok(model.headBone.rotation.y < -.5);
  for (const gesture of ['checkWatch', 'wipeBrow', 'stretch', 'greet']) {
    p.state = 'idle';
    p.gesture = gesture;
    simulate(20);
    assert.equal(model.curState, gesture);
    const action = model.actions[gesture];
    assert.ok(action.getClip().validate());
    const wrist = model.handR.getWorldPosition(new THREE.Vector3());
    const head = model.headBone.getWorldPosition(new THREE.Vector3());
    if (gesture === 'stretch' || gesture === 'greet') assert.ok(wrist.y > head.y);
    if (gesture === 'wipeBrow') assert.ok(wrist.distanceTo(head) < .3);
  }
  p.hitT = .3;
  tick();
  assert.equal(model.curState,'hit');
  p.hitT = 0;
  p.armsUp = true;
  tick();
  assert.equal(model.curState,'idle');
  p.armsUp = false;
  p.state = 'walk';
  for (const [speed, gait] of [[1.3,'stroll'],[1.7,'walk'],[3.9,'jog']]) {
    p.walkPace = p.speed = speed;
    tick();
    assert.equal(model.curState, gait);
  }
  p.state = 'flee';
  tick();
  assert.equal(model.curState, 'run');
  p.despawn();
  p.spawn(HARBOR.x + 2, HARBOR.z);
  tick();
  assert.equal(model.curState, 'idle');
  assert.equal(p.gesture, null);
});
