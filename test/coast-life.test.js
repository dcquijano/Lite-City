import test from 'node:test';
import assert from 'node:assert/strict';
import { CityLayout, inBounds } from '../src/world/CityLayout.js';
import { BYWAYS, PARKWAY, shoreAt } from '../src/world/CoastRoad.js';
import { insideChannel, channelGeometry } from '../src/world/Waterways.js';
import { roadRoute } from '../src/world/Navigation.js';
import { COAST_STOPS } from '../src/world/Transit.js';
import { BAR, CLUB, PIER } from '../src/world/BeachClub.js';
import { acquireModel, releaseModel, VEHICLE_TYPES, wheelGeometry } from '../src/vehicles/VehicleTypes.js';
import { getCharacterClips } from '../src/player/CharacterRig.js';

globalThis.localStorage = { getItem: () => null, setItem() {} };
const { CityLife, lifeState } = await import('../src/social/CityLife.js');
const { raceEvents, RaceGrid } = await import('../src/missions/Rivals.js');
const { VehicleManager } = await import('../src/vehicles/VehicleManager.js');
const layout = new CityLayout();

test('all parkway links are navigable in both directions, including the river crossings', () => {
  let bridges = 0;
  for (const path of BYWAYS) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      if (insideChannel(b.x, b.z)) bridges++;
      for (let n = 0; n <= 4; n++) {
        const x = a.x + (b.x-a.x)*n/4, z = a.z + (b.z-a.z)*n/4;
        assert.ok(inBounds(x, z, 9));
        assert.equal(layout.surfaceAt(x,z), 'asphalt');
        assert.equal(layout.inWater(x,z), false);
      }
    }
    const target = path[Math.floor(path.length/2)];
    for (const [from,to] of [[target,{x:0,z:0}], [{x:0,z:0},target]]) {
      const route = roadRoute(from.x,from.z,to);
      assert.ok(route.length > 2);
      for (let j=1; j<route.length; j++) {
        const a=route[j-1], b=route[j];
        assert.ok(layout.onRoad((a.x+b.x)/2,(a.z+b.z)/2));
      }
    }
  }
  assert.ok(bridges >= 3);
  assert.ok(PARKWAY.length > 200);
  for (const connector of BYWAYS.slice(1)) {
    assert.ok(PARKWAY.some(p => p.x===connector.at(-1).x && p.z===connector.at(-1).z));
  }
});

test('coast, inland water and piers agree with gameplay surfaces', () => {
  assert.equal(layout.surfaceAt(518,0), 'water');
  assert.equal(layout.surfaceAt(-501,0), 'water');
  assert.equal(layout.inWater(PIER.x,PIER.z), false);
  for (const p of [BAR,CLUB,PIER]) assert.equal(layout.surfaceAt(p.x,p.z),'wood');
  for (const x of [-372,-335,-199,92,300,645]) {
    const z=shoreAt(x);
    assert.ok(!layout.inWater(x,z-1));
    assert.ok(layout.inWater(x,z+1));
  }
  const geo=channelGeometry();
  assert.ok(geo.attributes.coastDepth.array.every(v=>Number.isFinite(v) && v>=0));
  assert.equal(geo.attributes.coastDepth.count,geo.attributes.position.count);
  geo.dispose();
});

test('new bodywork, lenses, glass, rims and plates contain valid geometry and share cached models', () => {
  for (const id of ['spider','volta','summit','bus']) {
    const spec=VEHICLE_TYPES[id];
    const model=acquireModel(id,spec.colors[0]);
    const copy=acquireModel(id,spec.colors[0]);
    assert.equal(model,copy);
    for (const geometry of [model.body,model.glass,model.plates,model.head,model.tail,wheelGeometry(id)]) {
      assert.ok(geometry.attributes.position.count>0);
      for(const attr of Object.values(geometry.attributes))assert.ok(attr.array.every(Number.isFinite));
    }
    model.body.computeBoundingBox();
    assert.ok(model.body.boundingBox.max.z >= spec.size[1]/2-.12);
    releaseModel(copy);
    releaseModel(model);
    assert.equal(model.refs,0);
  }
});

test('all three rival routes have reachable sequential timing gates and finite finish samples', () => {
  const events=raceEvents();
  assert.equal(events.length,3);
  for (const def of events) {
    const line = Object.create(RaceGrid.prototype);
    line.path=def.route;
    line.metres=[0];
    let gate=0;
    for(let i=1;i<def.route.length;i++) {
      const a=def.route[i-1],b=def.route[i];
      line.metres.push(line.metres.at(-1)+Math.hypot(b.x-a.x,b.z-a.z));
      if(b===def.points[gate]) gate++;
      assert.ok(layout.onRoad(b.x,b.z));
    }
    assert.equal(gate,def.points.length);
    assert.equal(def.points.at(-1),def.route.at(-1));
    assert.deepEqual(line.at(-1),def.route[0]);
    assert.deepEqual(line.at(line.metres.at(-1)+1),def.route.at(-1));
  }
});

test('a held accelerator cannot launch a car during the countdown', () => {
  const controls={throttle:1,steer:.5,brake:1,handbrake:false};
  const game={canControl:true,player:{inVehicle:{controls}},mission:{active:{countdown:1.5}}};
  VehicleManager.prototype.sampleControls.call({game},1/60);
  assert.deepEqual(controls,{throttle:0,steer:0,brake:0,handbrake:true});
});

test('dance clips loop continuously and exercise arms, hips and feet', () => {
  const clips=getCharacterClips();
  for(const clip of [clips.dance,clips.wave]) {
    for (const name of ['Hips','UpperArmR','ThighL','FootR']) {
      const track=clip.tracks.find(t=>t.name.startsWith(name+'.'));
      assert.ok(track);
      const size=track.getValueSize();
      for(let i=0;i<size;i++) assert.ok(Math.abs(track.values[i]-track.values.at(-size+i))<1e-5);
    }
  }
});

test('social state supports old saves, guards bounds and charges only successful dates', () => {
  assert.deepEqual(lifeState(),{happiness:55,bond:60,dates:0,together:false});
  assert.deepEqual(lifeState({happiness:-7,bond:123,dates:-1,together:'false'}),
    {happiness:0,bond:100,dates:0,together:false});
  const life=Object.create(CityLife.prototype);
  const game=life.game={player:{...BAR,alive:true},economy:{cash:10,spend(cost){
    if (cost>this.cash)return false;
    this.cash-=cost;
    return true;
  }},hud:{toast(){},subtitle(){}}};
  life.refresh=()=>{};
  life.state=lifeState({together:true});
  life.interact();
  assert.equal(life.state.dates,0);
  assert.equal(game.economy.cash,10);
  game.economy.cash=50;
  life.interact(); life.interact();
  assert.equal(game.economy.cash,30);
  assert.deepEqual(lifeState(JSON.parse(JSON.stringify(life))),{happiness:63,bond:64,dates:1,together:true});
});

test('Coastliner stops coincide with six curbside shelters on asphalt', () => {
  assert.equal(COAST_STOPS.length,6);
  for (const stop of COAST_STOPS) {
    assert.ok(layout.props.busStops.some(s=>s.x===stop.x && Math.abs(s.z-stop.z)<7));
    assert.ok(layout.onRoad(stop.x,stop.z));
  }
});
