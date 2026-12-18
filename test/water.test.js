import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readFile } from 'node:fs/promises';
import { DiveSites } from '../src/world/DiveSites.js';
import { DIVE_SITES } from '../src/world/Waterways.js';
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
  advance(60,{dive:true});
  assert.equal(player.model.curState,'dive');
  assert.ok(player.diveDepth>3.8 && player.air<100);
  const level=player.diveDepth;
  advance(45,{});
  assert.ok(Math.abs(level-player.diveDepth)<.01);
  advance(90,{dive:true});
  assert.ok(player.y > -player.waterDepth && player.y < -player.waterDepth+.5);
  advance(100,{rise:true});
  assert.ok(player.swimming && player.diveDepth<.01);
  game.cam.yaw=Math.PI/2;
  advance(460,{fwd:true});
  assert.ok(player.x > -487 && player.grounded && !player.swimming);
});

test('ocean dives, camera, automatic ascent, relics and animated manta',async t=>{
  const {ThirdPersonCamera}=await import('../src/player/ThirdPersonCamera.js');
  const physics=await PhysicsWorld.create();
  t.after(()=>physics.dispose());
  const builds=[new GeoBuilder(),new GeoBuilder(),new GeoBuilder()];
  buildTerrain(...builds);
  physics.addTerrain(builds);
  const noop=()=>{};
  let paid=0;
  const g={state:'playing', layout,physics,time:0,scene:new THREE.Scene(),
    assets:{mat:{vertex:new THREE.MeshBasicMaterial(),vertexFlat:new THREE.MeshStandardMaterial()}},
    hud:{banner:noop,toast:noop},fx:{sparks:noop,waterSplash:noop},saveGame:noop,
    audio:{pickup:noop,footstep:noop},economy:{add:n=>paid+=n},combat:{currentWeapon:{type:'melee'}}};
  const sites=new DiveSites({...g,root:g.scene},{async loadAsync(path){
    const buf=await readFile(new URL('../public/'+path,import.meta.url));
    return new GLTFLoader().parseAsync(Uint8Array.from(buf).buffer,'');
  }});
  await sites.ready;
  assert.ok(sites.mixer);
  const p=g.player=new Player(g);
  t.after(()=>p.model.dispose());
  const camera=new THREE.PerspectiveCamera();
  g.cam=new ThirdPersonCamera(g,camera);
  for(const [i,site] of DIVE_SITES.entries()){
    assert.equal(layout.districtAt(site.x,site.z).id,site.id);
    p.teleport(site.x,site.z);
    g.cam.snap=true;
    function step(n,ctl){
      for(let k=0;k<n;k++){
        physics.update(1/60);
        g.time+=1/60;
        p.update(1/60,ctl);
        g.cam.update(1/60);
        sites.update(g,1/60,camera.position,g.time);
      }
    }
    step(1,{});
    assert.equal(paid,i*3500);
    step(490,{dive:true});
    assert.ok(p.diveDepth>31 && camera.position.y < -25, JSON.stringify([site.id,p.pos,p.diveDepth,camera.position]));
    assert.equal(paid,(i+1)*3500);
    p.air=.02;
    step(410,{dive:true});
    assert.ok(p.diveDepth<.01 && camera.position.y>0);
    step(60,{});
    assert.ok(p.air>15);
    assert.equal(paid,(i+1)*3500);
  }
  assert.equal(sites.found.size,2);
  assert.ok(sites.mixer.time>0);
});

test('software renderer animates morphs and keeps the submerged view free of sky and rain',async()=>{
  const {CanvasPipeline}=await import('../src/core/software/CanvasPipeline.js');
  const scene=new THREE.Scene();
  scene.fog=new THREE.Fog(0x07476a,.5,30);
  const geo=new THREE.PlaneGeometry(1,1);
  geo.morphAttributes.position=[geo.attributes.position.clone()];
  geo.morphAttributes.position[0].setX(0,-1);
  const mesh=new THREE.Mesh(geo,new THREE.MeshBasicMaterial());
  mesh.position.z=-3;
  scene.add(mesh);
  const camera=new THREE.PerspectiveCamera(60,1,.1,100);
  const env={sky:{visible:false},stars:{visible:false},rain:{visible:false},rainF:1,
    lightDir:new THREE.Vector3(0,1,0),dayF:1,goldF:0,nightF:0,overcastF:0,lightningF:0};
  const pipeline=new CanvasPipeline({scene,camera,env,fx:{max:0},assets:{mat:{}},
    canvas:{getContext:()=>({putImageData(){}})}});
  pipeline.image={width:64,height:64,data:new Uint8ClampedArray(64*64*4)};
  pipeline.raster.resize(pipeline.image);
  pipeline.render();
  assert.deepEqual([...pipeline.image.data.slice(0,4)],[7,71,106,255]);
  assert.equal(pipeline.vertices[0].x,-.5);
  mesh.morphTargetInfluences[0]=1;
  pipeline.render();
  assert.equal(pipeline.vertices[0].x,-1);
  geo.dispose();
  mesh.material.dispose();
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
