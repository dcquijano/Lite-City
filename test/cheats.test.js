import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyCheat } from '../src/core/Cheats.js';
import { Player } from '../src/player/Player.js';

globalThis.localStorage = {getItem:()=>null};
const {CombatSystem} = await import('../src/combat/CombatSystem.js');
function session() {
  const noop=()=>{};
  const player=Object.assign(Object.create(Player.prototype),{health:10,alive:true,x:0,y:0,z:0});
  const g={player,scene:new THREE.Scene(),cheats:{},
    police:{setWanted(n){this.wanted=n;},reset(){this.wanted=0;},reportCrime:noop},
    economy:{equippedWeapon:'pistol',cash:0,weapons:{pistol:{owned:true,mag:0,reserve:0}},add(n){this.cash+=n;}},
    hud:{updateWeapon:noop,setArrest:noop,toast:noop},audio:{empty:noop,gunshot:noop},
    fx:{emit:noop,sparks:noop},peds:{notify:noop},traffic:{},
    cam:{yaw:0,getAimRay:()=>({ox:0,oy:2,oz:-3,dx:0,dy:0,dz:1}),addShake:noop}};
  player.game=g;
  g.combat=new CombatSystem(g);
  g.combat.hitscan=()=>({hit:false,px:0,py:1,pz:10});
  return g;
}

test('cheats restore health, toggle protection and manage wanted stars',()=>{
  const g=session(), p=g.player;
  assert.equal(applyCheat(g,'constructor'),null);
  p.inVehicle={repair(){this.repaired=true;}};
  applyCheat(g,'  hesoyam ');
  assert.deepEqual([p.health,p.armor,p.inVehicle.repaired,g.economy.cash],[100,100,true,250000]);
  applyCheat(g,'GODMODE');
  p.takeDamage(1000);
  assert.equal(p.health,100);
  applyCheat(g,'GODMODE');
  assert.equal(g.cheats.god,false);
  applyCheat(g,'GILLS');
  p.diveDepth=5;
  p.updateDive(5,{});
  assert.equal(p.air,100);
  for(const [code,n] of [['SWAT',4],['ARMY',6],['CLEARWANTED',0]]){
    applyCheat(g,code);
    assert.equal(g.police.wanted,n);
  }
  assert.deepEqual(session().cheats,{});
});

test('infinite ammo works from empty and disabling it restores normal consumption',()=>{
  const g=session(), c=g.combat;
  applyCheat(g,'INFINITEAMMO');
  c.fire();
  assert.equal(c.tNext,1);
  assert.equal(c.state.mag,0);
  applyCheat(g,'GUNS');
  assert.ok(g.economy.weapons.smg.owned);
  c.fire();
  assert.equal(c.state.mag,12);
  applyCheat(g,'INFINITEAMMO');
  c.fire();
  assert.equal(c.state.mag,11);
});
