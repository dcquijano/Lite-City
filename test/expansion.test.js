import test from 'node:test';
import assert from 'node:assert/strict';
import { CityLayout, inBounds, RUNWAY } from '../src/world/CityLayout.js';
import { roadRoute } from '../src/world/Navigation.js';
import { Economy } from '../src/economy/Economy.js';
import { BONES, NPC_VARIANTS, buildCharacterGeometry, getCharacterClips } from '../src/player/CharacterRig.js';
import { Emitter } from '../src/core/Emitter.js';

globalThis.localStorage = { getItem: () => null, setItem() {} };
const { MissionSystem, buildMissionDefs } = await import('../src/missions/MissionSystem.js');
const { HARBOR } = await import('../src/world/HarborStart.js');
const layout = new CityLayout();
const jobs = buildMissionDefs(layout).filter(d => d.travel && !d.rivals);

test('all 120 blocks share connected streets with stable core addresses', () => {
  assert.equal(layout.blocks.length, 120);
  assert.equal(layout.block(5, 5).id, 35);
  assert.equal(layout.block(0, 0).id, 0);
  const seen = new Set([layout.node(0, 0)]);
  for (const p of seen) {
    for (let dir = 0; dir < 4; dir++) {
      const q = layout.neighbor(p, dir);
      if (!q) continue;
      assert.equal(layout.neighbor(q, (dir + 2) % 4), p);
      seen.add(q);
    }
  }
  assert.equal(seen.size, 143);
  for (const b of layout.blocks) {
    assert.equal(layout.blockAt(b.cx, b.cz), b);
    assert.equal(layout.rings[b.id].block, b);
    assert.equal(layout.districtAt(b.cx, b.cz).id, b.district);
  }
});

test('GPS takes the closest taxiway and stays on asphalt between projected points', () => {
  for (const [x, link] of [[-275, 0], [400, 420]]) {
    const route = roadRoute(x, 210, { x: link + 12, z: RUNWAY.z });
    assert.ok(route.some(p => p.x === link && p.z === RUNWAY.z));
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1], b = route[i];
      assert.ok(a.x === b.x || a.z === b.z);
      for (let k = 0; k < 32; k++) {
        assert.equal(layout.surfaceAt(a.x + (b.x - a.x) * k / 32, a.z + (b.z - a.z) * k / 32), 'asphalt');
      }
    }
  }
});

test('six additional jobs have clear destinations and unique save keys', () => {
  assert.equal(jobs.length, 6);
  assert.equal(new Set(buildMissionDefs(layout).map(d => d.id)).size, 16);
  for (const d of jobs) {
    for (const p of [d.start, ...(d.points || d.stages.flat())]) {
      assert.ok(inBounds(p.x, p.z), d.name);
      assert.ok(!layout.insideBuilding(p.x, p.z, 0.6), d.name);
      assert.ok(!layout.inWater(p.x, p.z), d.name);
      if (p.mode !== 'walk') assert.ok(layout.onRoad(p.x, p.z), d.name);
      assert.ok(!layout.colliders.some(c => Math.abs(p.x - c.x) < c.hx + 0.4 &&
        Math.abs(p.z - c.z) < c.hz + 0.4), d.name);
    }
  }
});

test('every rig vertex has valid joint indices and normalized weights', () => {
  const e = new Economy();
  assert.equal(BONES.length, 17);
  for (const outfit of [e.previewDriver('kai'), e.previewDriver('mira'), ...NPC_VARIANTS]) {
    const geometry = buildCharacterGeometry(outfit);
    const { skinIndex, skinWeight, position, normal } = geometry.attributes;
    assert.equal(skinIndex.count, position.count);
    assert.ok(skinIndex.array.every(i => i < BONES.length));
    assert.ok(position.array.every(Number.isFinite) && normal.array.every(Number.isFinite));
    for (let i = 0; i < skinWeight.count; i++) {
      assert.ok(Math.abs(skinWeight.getX(i) + skinWeight.getY(i) - 1) < 0.00001);
    }
    geometry.dispose();
  }
  const tracks = getCharacterClips().walk.tracks;
  for (const name of ['FootL', 'FootR']) assert.ok(tracks.some(t => t.name.includes(name)));
});

test('driver selection survives saves, clothing changes and pre-expansion files', () => {
  const e = new Economy();
  e.reset('mira');
  assert.deepEqual(e.outfit, e.previewDriver('mira'));
  e.equipped.shirt = 'top_white';
  const save = JSON.parse(JSON.stringify(e));
  e.reset('kai');
  e.fromJSON(save);
  assert.equal(e.outfit.driver, 'mira');
  assert.equal(e.outfit.shirt, 0xf2f2f2);
  delete save.driver;
  e.fromJSON(save);
  assert.equal(e.outfit.driver, 'kai');
  assert.equal(e.outfit.shirt, 0xf2f2f2);
});

function advanceTo(sys,id) {
  const index = sys.defs.findIndex(d=>d.id===id);
  assert.ok(index>=0);
  sys.fromJSON(Object.fromEntries(sys.defs.slice(0,index).map(d=>[d.id,{completed:true}])));
}

function simulation() {
  const noop = () => {};
  const car = { speed: 0, speedKmh: 0 };
  const stats = { effects: [], failures: [], markers: 0, saves: 0 };
  const game = {
    layout, economy: new Economy(), events: new Emitter(), player: { ...HARBOR, inVehicle: car },
    markers: { create: () => { stats.markers++; return { remove: () => stats.markers-- }; } },
    city: { landmarks: { celebrate: () => stats.effects.push('celebrate'), flyby: () => stats.effects.push('flyby') } },
    hud: { banner: noop, hint: noop, toast: noop, subtitle: noop, setObjective: noop },
    ui: { showMissionFail: (d, reason) => stats.failures.push(reason) },
    audio: { checkpoint: noop, error: noop, pickup: noop, missionComplete: noop, missionFail: noop },
    saveGame: () => stats.saves++,
  };
  const sys = new MissionSystem(game);
  sys.init();
  return { sys, game, p: game.player, stats, car };
}

test('clinic diversion grants care and rent once, and replays unlock after the campaign',()=>{
  const {sys,game,p}=simulation();
  assert.equal(sys.selectReplay('package'),false);
  advanceTo(sys,'package');
  game.excursions={owned:new Set(['house'])};
  const cash=game.economy.cash;
  sys.start('package');
  const def=sys.def('package');
  Object.assign(p,def.pickup);
  sys.update(.1);
  sys.active.divert();
  assert.notDeepEqual(sys.active.def.drop,def.drop);
  Object.assign(p,sys.active.def.drop);
  sys.update(.1);
  assert.equal(sys.freeCare,true);
  assert.equal(game.economy.cash,cash+def.reward+60);
  sys.fromJSON(Object.fromEntries(sys.defs.map(d=>[d.id,{completed:true}])));
  assert.ok(sys.selectReplay('package'));
  assert.equal(sys.next,def);
  assert.ok(sys.start('package'));
  assert.equal(sys.active.def.drop,def.drop);
  sys.complete(sys.active);
  assert.ok(!sys.next);
});

test('only the next quest is visible and startable across abort, completion and save reload',()=>{
  const {sys,p}=simulation();
  const [first,second,third]=sys.defs;
  const shown=()=>sys.startMarkers.filter(s=>!s.marker.hidden).map(s=>s.def.id);
  assert.deepEqual(shown(),[first.id]);
  assert.equal(sys.getBlips().length,1);
  Object.assign(p,second.start);
  assert.equal(sys.nearbyStart(),null);
  assert.equal(sys.start(second.id),false);
  assert.equal(sys.travelTo(second),false);
  Object.assign(p,first.start);
  assert.ok(sys.start(first.id));
  assert.deepEqual(shown(),[]);
  sys.abort(true);
  assert.deepEqual(shown(),[first.id]);
  sys.start(first.id);
  sys.complete(sys.active);
  assert.deepEqual(shown(),[second.id]);
  assert.equal(sys.start(first.id),false);
  sys.fromJSON({[first.id]:{completed:true},[third.id]:{completed:true}});
  assert.deepEqual(shown(),[second.id]);
  sys.fromJSON(Object.fromEntries(sys.defs.map(d=>[d.id,{completed:true}])));
  assert.deepEqual(shown(),[]);
  assert.deepEqual(sys.getBlips(),[]);
});

for (const d of jobs) test(d.name + ' pays once, releases markers and persists progress', () => {
  const { sys, p, stats, car, game } = simulation();
  advanceTo(sys,d.id);
  assert.ok(sys.start(d.id));
  assert.ok(!sys.start(d.id));
  const start = game.economy.cash;
  if (d.points) sys.update(3.3);
  for (const target of d.points || d.stages.flatMap(s => [s].flat().reverse())) {
    p.x = target.x;
    p.z = target.z;
    if (target.mode === 'walk') {
      p.inVehicle = car;
      sys.update(1);
      assert.ok(sys.active);
      p.inVehicle = null;
    } else {
      p.inVehicle = car;
      if (target.mode === 'park' || target.minSpeed) {
        car.speed = target.minSpeed ? 1 : 7;
        car.speedKmh = car.speed * 3.6;
        sys.update(2);
        assert.ok(sys.active.blips().some(b => b.x === p.x && b.z === p.z));
      }
      car.speed = target.minSpeed ? 29 : 0;
      car.speedKmh = 3.6 * car.speed;
    }
    sys.update(2);
  }
  assert.equal(sys.active, null);
  assert.deepEqual(stats.failures, []);
  assert.equal(stats.markers, 16);
  assert.equal(stats.saves, 1);
  assert.ok(game.economy.cash >= start + d.reward);
  assert.deepEqual(stats.effects, d.effect ? [d.effect] : []);
  const other = simulation().sys;
  other.fromJSON(JSON.parse(JSON.stringify(sys.toJSON())));
  assert.equal(other.prog(d.id).count, 1);
});

test('park hold resets on departure, cargo breaks only after loading, failures and aborts clean up', () => {
  const { sys, p, game, stats, car } = simulation();
  advanceTo(sys,'solara');
  assert.equal(sys.nearbyStart().id, 'solara');
  advanceTo(sys,'coldchain');
  sys.start('coldchain');
  game.events.emit('vehicleImpact', car, 40);
  Object.assign(p, sys.active.blips()[0]);
  sys.update(1);
  p.x -= 18;
  sys.update(0.1);
  p.x += 18;
  sys.update(1);
  assert.equal(sys.active.stage, 0);
  sys.update(1);
  assert.equal(sys.active.integrity, 100);
  game.events.emit('vehicleImpact', car, 40);
  sys.update(0.1);
  assert.equal(sys.active, null);
  assert.equal(stats.failures.length, 1);
  assert.equal(stats.saves, 0);
  assert.equal(game.events._l.get('vehicleImpact').size, 0);
  sys.start('coldchain');
  assert.equal(sys.active.stage,1);
  assert.equal(sys.active.integrity,100);
  sys.abort(true);
  assert.equal(game.events._l.get('vehicleImpact').size, 0);
  advanceTo(sys,'solara');
  sys.start('solara');
  sys.update(167);
  assert.equal(stats.failures.length, 2);
  assert.equal(stats.markers, 16);
});

test('mission travel checks occupancy and wanted level, retry can recover the original parked car', () => {
  const { sys, p, game, car } = simulation();
  advanceTo(sys,'freight');
  const d = sys.def('freight');
  p.alive = true;
  p.followVehicle = () => { p.x = car.x; p.z = car.z; };
  game.police = { wanted: 1 };
  game.cam = {};
  const other = { x: d.start.x, z: d.start.z, active: true };
  game.vehicles = { list: [car, other], enter: v => { p.inVehicle = v; } };
  car.isDrivable = true;
  car.place = (x, z) => { car.x = x; car.z = z; };
  assert.equal(sys.travelTo(d), false);
  game.police.wanted = 0;
  assert.ok(sys.travelTo(d));
  assert.ok(Math.abs(car.x - other.x) >= 5);
  const first = sys.active;
  p.inVehicle = null;
  sys.restart();
  assert.notEqual(sys.active, first);
  assert.equal(sys.active.def.id, d.id);
  assert.equal(p.inVehicle, car);
});

test('the full runway, port pavement and festival plaza use matching surface heights', () => {
  for (const link of RUNWAY.links) for (let z = RUNWAY.z; z < -490; z++) {
    assert.equal(layout.surfaceAt(link, z), 'asphalt');
    assert.equal(layout.groundY(link, z), 0.04);
  }
  assert.equal(layout.surfaceAt(315, 254), 'concrete');
  assert.equal(layout.groundY(315, 254), 0.057);
  assert.equal(layout.surfaceAt(-254, 232), 'concrete');
  assert.equal(layout.groundY(-254, 232), 0.045);
  assert.equal(layout.surfaceAt(-163, 234), 'sand');
});

test('Coastliner requires a bus, full stops and all six stages before paying once', () => {
  const {sys,car,p,stats,game}=simulation();
  advanceTo(sys,'coastliner');
  const mission=sys.def('coastliner');
  const initial=game.economy.cash;
  assert.equal(sys.start(mission.id),false);
  car.typeId='bus';
  assert.ok(sys.start(mission.id));
  for(const [i,stop] of mission.stages.entries()) {
    Object.assign(p,{x:stop.x,z:stop.z});
    car.speed=1.5;
    sys.update(2.1);
    assert.equal(sys.active.stage,i);
    car.speed=0;
    sys.update(1.3);
    assert.equal(sys.active.stage,i);
    sys.update(.8);
  }
  assert.equal(sys.active,null);
  assert.equal(sys.prog(mission.id).count,1);
  assert.equal(stats.saves,1);
  assert.ok(game.economy.cash>=initial+mission.reward);
});
