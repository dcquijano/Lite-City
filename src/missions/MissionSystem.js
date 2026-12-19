import { venues } from '../world/Excursions.js';
import { COAST_STOPS, DEPOT } from '../world/Transit.js';
import { raceEvents, RaceGrid } from './Rivals.js';
import { coastJobs, lastFerryMission } from './Coast.js';
import { Pedestrian, randomOutfit } from '../ai/Pedestrian.js';
import { fmtMoney, clamp } from '../utils/math.js';
import * as THREE from 'three';

const rp = (b, edge, f) => {
  const i = 2.6;
  if (edge === 'N') return { x: b.x0 + i + f * (b.w - 2 * i), z: b.z0 + i };
  if (edge === 'S') return { x: b.x0 + i + f * (b.w - 2 * i), z: b.z1 - i };
  if (edge === 'W') return { x: b.x0 + i, z: b.z0 + i + f * (b.d - 2 * i) };
  return { x: b.x1 - i, z: b.z0 + i + f * (b.d - 2 * i) };
};

export function buildMissionDefs(layout) {
  const L = layout, S = L.specials;
  const n = (i, j) => L.node(i, j);
  const garage = S.garage;
  const raceNodes = [[5, 1], [4, 1], [3, 1], [2, 1], [1, 1], [1, 2], [1, 3], [2, 3], [3, 3], [3, 4], [3, 5], [4, 5], [5, 5], [5, 4], [5, 3], [5, 2], [5, 1]];
  const sprint = [[-110, 228], [-70, 236], [-30, 226], [0, 252], [0, 289], [34, 228], [80, 236], [130, 226]];
  const b22 = L.block(2, 2);
  return [
    ...coastJobs(),
    ...raceEvents(),
    {
      id:'coastliner',name:'Coastliner 02',type:'coast',icon:'B',difficulty:2,reward:1800,limit:200,
      needsVehicle:true,bus:true,start:DEPOT,
      brief:'Drive the waterfront bus. Stop for two seconds at each of six blue shelters.',
      stages:COAST_STOPS.map(p=>({...p,label:p.name,mode:'park',hold:2,radius:5.8})),
    },
    {
      id: 'package', name: 'Package Run', type: 'delivery', reward: 900, icon: 'P', difficulty: 1,
      brief: 'Grab the parcel downtown and rush it to the boardwalk before the client loses patience.',
      start: { x: garage.marker.x + 9, z: garage.marker.z + 0.5 },
      pickup: rp(L.block(3, 0), 'S', 0.5), drop: { x: -35, z: 221 }, limit: 170,
    },
    {
      id: 'taxi', name: 'Downtown Taxi', type: 'taxi', reward: 1100, icon: 'T', difficulty: 2, needsVehicle: false,
      brief: 'Pick up fares in any vehicle and get them to their destination quickly — and smoothly.',
      start: rp(b22, 'N', 0.12),
      legs: [
        { pickup: rp(b22, 'N', 0.4), drop: { x: -136.5, z: 35 }, limit: 80, label: 'St. Marina Hospital' },
        { pickup: { x: -138, z: 38 }, drop: { x: -35, z: 206.5 }, limit: 95, label: 'the Boardwalk' },
      ],
    },
    {
      id: 'race', name: 'Midnight Circuit', type: 'race', reward: 1500, icon: 'R', difficulty: 3, needsVehicle: true,
      brief: 'Beat the clock through 17 checkpoints around the city grid. Bring something fast.',
      start: rp(L.block(5, 0), 'S', 0.3),
      points: raceNodes.map(([i, j]) => ({ x: n(i, j).x, z: n(i, j).z })), limit: 82,
    },
    {
      id: 'collect', name: 'Grand Collection', type: 'collect', reward: 2400, icon: 'V', difficulty: 3,
      brief: 'A client wants three specific cars delivered to the Dockside Garage. The owners will call the cops.',
      start: { x: S.gas.lot.x0 + 5, z: S.gas.lot.z1 - 5 },
      targets: [
        { type: 'sports', color: 0xf1c40f, at: { x: n(1, 4).x + 35, z: n(1, 4).z + 5.9, yaw: Math.PI / 2 } },
        { type: 'pickup', color: 0x1f618d, at: { x: n(4, 4).x + 5.9, z: n(4, 4).z + 35, yaw: 0 } },
        { type: 'sedan', color: 0xe67e22, at: { x: n(3, 0).x + 35, z: n(3, 0).z - 5.9, yaw: -Math.PI / 2 } },
      ],
      zone: { x: garage.marker.x + 6, z: garage.marker.z + 13, r: 12 },
    },
    {
      id: 'escape', name: 'Hot Pursuit', type: 'escape', reward: 2000, icon: '!', difficulty: 4,
      brief: 'The getaway car is waiting. The police are already on your tail — lose them.',
      start: { x: 60, z: 221 }, car: { x: 92, z: 221.5, yaw: -Math.PI / 2 }, limit: 300,
    },
    {
      id: 'dash', name: 'Beach Dash', type: 'checkpoints', reward: 750, icon: 'D', difficulty: 2,
      brief: 'Sprint along the waterfront and out to the end of the pier. Every second counts.',
      start: { x: -150, z: 221 }, points: sprint.map(([x, z]) => ({ x, z })), limit: 58, radius: 3.6,
    },
  ];
}

class Base {
  constructor(sys, def) {
    this.sys = sys;
    this.game = sys.game;
    this.def = def;
    this.markers = [];
    this.t = 0;
    this.timer = null;
  }
  marker(x, z, color = 0x3ca8ff, radius = 4, height = 30, opacity = 0.28) {
    const m = this.game.markers.create({ x, z, color, radius, height, opacity });
    this.markers.push(m);
    return m;
  }
  removeMarker(m) {
    if (!m) return;
    m.remove();
    const i = this.markers.indexOf(m);
    if (i >= 0) this.markers.splice(i, 1);
  }
  near(x, z, r) {
    return this.distanceTo(x, z) < r;
  }
  distanceTo(x, z) {
    const p = this.game.player;
    return Math.hypot(p.x - x, p.z - z);
  }
  start() {}
  update() {}
  objective() { return { title: this.def.name, lines: [], timer: this.timer }; }
  blips() { return []; }
  cleanup() {
    for (const m of this.markers) m.remove();
    this.markers = [];
  }
  complete(bonus = 0, detail = '') { this.sys.complete(this, bonus, detail); }
  fail(reason) { this.sys.fail(this, reason); }
  onPlayerDown() { this.fail('You were taken out of the action'); }
}

class Delivery extends Base {
  divert() {
    if (this.stage !== 1 || this.clinic) return;
    this.clinic = true;
    const h = this.game.layout.specials.hospital.marker;
    this.def = {...this.def, drop:{x:h.x,z:h.z+6}};
    this.removeMarker(this.m);
    this.m = this.marker(this.def.drop.x,this.def.drop.z,0x49edb2,4);
    this.game.hud.subtitle('Lia · The clinic needs that shipment. I’ll tell the client.',3200);
  }
  start() {
    this.stage = 0;
    this.left = this.def.limit;
    this.m = this.marker(this.def.pickup.x, this.def.pickup.z, 0x35e37a, 3.2);
  }
  update(dt) {
    const d = this.def;
    if (this.stage === 0) {
      if (this.near(d.pickup.x, d.pickup.z, 3.6)) {
        this.stage = 1;
        this.removeMarker(this.m);
        this.m = this.marker(d.drop.x, d.drop.z, 0xff4b4b, 4);
        this.game.audio.pickup();
        this.game.hud.subtitle('Lia · The clinic needs these supplies too. Stay on route for a tip or divert for free first aid.',5000);
      }
    } else {
      this.left -= dt;
      this.timer = this.left;
      if (this.left <= 0) return this.fail('The client got tired of waiting');
      if (this.near(d.drop.x, d.drop.z, 4.5)) {
        if (this.clinic) this.sys.freeCare = true;
        this.complete(this.clinic ? 0 : Math.floor(this.left)*2, this.clinic ? 'Clinic supplied · Free ambulance call' : 'Boardwalk delivery');
      }
    }
  }
  objective() {
    const target = this.stage ? this.def.drop : this.def.pickup;
    return {
      title: this.def.name,
      lines: [this.stage === 0 ? 'Pick up the package' : this.clinic ? 'Bring supplies to St. Marina' : 'Deliver to the boardwalk or divert to the clinic'],
      timer: this.stage ? this.left : null,
      distance: this.distanceTo(target.x, target.z),
    };
  }
  blips() {
    const t = this.stage === 0 ? this.def.pickup : this.def.drop;
    return [{ x: t.x, z: t.z, color: this.stage ? '#ff4b4b' : '#35e37a', label: 'Objective', pulse: true }];
  }
}

class Taxi extends Base {
  start() {
    this.leg = 0;
    this.earned = 0;
    this.offT = 0;
    this.ped = new Pedestrian(this.game, 'npc', randomOutfit());
    this.setupLeg();
    this.crashes = 0;
    this.onImpact = (v, dv) => { if (this.stage === 1 && v === this.game.player.inVehicle && dv > 6) { this.crashes++; this.game.hud.toast('Your passenger is not impressed…', 'warn', 1500); } };
    this.game.events.on('vehicleImpact', this.onImpact);
  }
  setupLeg() {
    const l = this.def.legs[this.leg];
    this.stage = 0;
    this.m = this.marker(l.pickup.x, l.pickup.z, 0xffd23c, 4.2);
    this.ped.spawn(l.pickup.x + 1.2, l.pickup.z, 0);
    this.ped.speed = 0;
    this.left = l.limit;
    this.timer = null;
  }
  update(dt) {
    const g = this.game, p = g.player, l = this.def.legs[this.leg];
    this.ped.animate(dt, g.camera.position, 1e9);
    if (this.stage === 0) {
      this.ped.faceTo(p.x, p.z, 6, dt);
      const v = p.inVehicle;
      if (v && v.typeId !== 'motorcycle' && this.near(l.pickup.x, l.pickup.z, 8) && Math.abs(v.speed) < 3) {
        this.stage = 1;
        this.ped.despawn();
        this.removeMarker(this.m);
        this.m = this.marker(l.drop.x, l.drop.z, 0xff4b4b, 4.5);
        g.audio.doorClose();
        g.hud.toast(`Passenger aboard — take them to ${l.label}`, 'good', 2600);
        this.offT = 0;
      } else if (this.near(l.pickup.x, l.pickup.z, 8) && !v) {
        g.hud.hint('Get in a car (not a motorcycle) to pick up your fare', 800);
      }
    } else {
      this.left -= dt;
      this.timer = this.left;
      if (!p.inVehicle) {
        this.offT += dt;
        if (this.offT > 15) return this.fail('You abandoned your passenger');
      } else this.offT = 0;
      if (this.left <= 0) return this.fail('The passenger got out in a huff');
      const v = p.inVehicle;
      if (v && v.wrecked) return this.fail('Your passenger didn\'t survive that');
      if (v && this.near(l.drop.x, l.drop.z, 8) && Math.abs(v.speed) < 4) {
        const fare = 350 + Math.floor(this.left) * 5 - this.crashes * 60;
        const pay = Math.max(120, fare);
        this.earned += pay;
        g.audio.cash();
        g.hud.toast(`Fare paid: ${fmtMoney(pay)}`, 'good', 2000);
        this.removeMarker(this.m);
        this.leg++;
        if (this.leg >= this.def.legs.length) this.complete(this.earned, `Fares earned: ${fmtMoney(this.earned)}`);
        else this.setupLeg();
      }
    }
  }
  objective() {
    const l = this.def.legs[this.leg];
    const target = this.stage ? l.drop : l.pickup;
    return {
      title: `${this.def.name}  (${this.leg + 1}/${this.def.legs.length})`,
      lines: [this.stage === 0 ? 'Drive to the passenger in a car' : `Take the passenger to ${l.label}`],
      timer: this.stage ? this.left : null,
      distance: this.distanceTo(target.x, target.z),
    };
  }
  blips() {
    const l = this.def.legs[this.leg];
    const t = this.stage === 0 ? l.pickup : l.drop;
    return [{ x: t.x, z: t.z, color: this.stage ? '#ff4b4b' : '#ffd23c', label: 'Fare', pulse: true }];
  }
  cleanup() {
    super.cleanup();
    this.game.events.off('vehicleImpact', this.onImpact);
    this.ped.despawn();
    this.ped.model.group.removeFromParent();
    this.ped.model.dispose();
  }
}

class Checkpoints extends Base {
  start() {
    this.i = 0;
    this.countdown = this.def.type === 'race' ? 3.2 : 0;
    this.left = this.def.limit;
    this.radius = this.def.radius || 10;
    if (this.def.rivals) {
      const {x,z,yaw}=this.def.start, g=this.game;
      g.player.inVehicle.place(x,z,yaw);
      g.player.followVehicle(0);
      g.cam.yaw=yaw;
      g.cam.snap=true;
      this.grid=new RaceGrid(g,this.def);
    }
    this.drawMarkers();
    this.offT = 0;
    this.go = this.countdown <= 0;
    if (this.countdown > 0) this.game.audio.checkpoint();
  }
  drawMarkers() {
    for (const m of this.markers) m.remove();
    this.markers = [];
    const pts = this.def.points;
    const last = this.i === pts.length - 1;
    this.marker(pts[this.i].x, pts[this.i].z, last ? 0xffffff : 0x3ca8ff, this.radius, 28, 0.3);
    if (this.i + 1 < pts.length) this.marker(pts[this.i + 1].x, pts[this.i + 1].z, 0x9fd4ff, this.radius * 0.7, 14, 0.12);
  }
  update(dt) {
    const g = this.game, p = g.player, pts = this.def.points;
    if (this.countdown > 0) {
      this.grid?.update(0,0);
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const after = Math.ceil(this.countdown);
      if (after !== before && after > 0) { g.audio.checkpoint(); g.hud.banner(String(after), '', 'info', 700); }
      if (this.countdown <= 0) { this.go = true; g.hud.banner('GO!', '', 'good', 900); g.audio.pickup(); }
      return;
    }
    this.left -= dt;
    this.timer = this.left;
    if (this.left <= 0) return this.fail('Out of time');
    if (this.def.type === 'race') {
      if (!p.inVehicle) {
        this.offT += dt;
        g.hud.hint('Get back in your vehicle!', 500);
        if (this.offT > 12) return this.fail('You abandoned the race');
      } else this.offT = 0;
    }
    this.grid?.update(dt,this.i);
    if (this.def.type==='race' && !p.inVehicle) return;
    const c = pts[this.i];
    if (this.near(c.x, c.z, this.radius + (this.def.type === 'race' ? 0 : 0.5))) {
      this.i++;
      g.audio.checkpoint();
      if (this.i >= pts.length) {
        if (this.grid) {
          const place=this.grid.position;
          const time=(this.def.limit-this.left).toFixed(2);
          return this.complete([0,1500,500,0][place], ['','1st','2nd','3rd'][place]+' place · '+time+' s');
        }
        this.complete(Math.floor(this.left) * (this.def.type === 'race' ? 25 : 12), `Finished with ${Math.floor(this.left)}s to spare`);
      } else {
        this.drawMarkers();
        if (this.def.type === 'race') this.left += 0; // no time extension
      }
    }
  }
  objective() {
    const pts = this.def.points;
    const target = pts[Math.min(this.i, pts.length - 1)];
    return {
      title: this.def.name,
      lines: [this.countdown > 0 ? 'Get ready…' : (this.grid ? 'Position '+this.grid.position+'/3  ·  ' : '') + `Checkpoint ${Math.min(this.i + 1, pts.length)}/${pts.length}`],
      timer: this.countdown > 0 ? null : this.left,
      distance: this.distanceTo(target.x, target.z),
    };
  }
  blips() {
    const pts = this.def.points;
    const c = pts[Math.min(this.i, pts.length - 1)];
    const out = [{ x: c.x, z: c.z, color: '#3ca8ff', label: 'Checkpoint', pulse: true }];
    if (this.i + 1 < pts.length) out.push({ x: pts[this.i + 1].x, z: pts[this.i + 1].z, color: '#9fd4ff', label: '', small: true });
    if (this.grid) out.push(...this.grid.blips());
    return out;
  }
  cleanup() {
    this.grid?.dispose();
    super.cleanup();
  }
}

class Collect extends Base {
  start() {
    const g = this.game, d = this.def;
    this.items = d.targets.map((t) => {
      const v = g.vehicles.create(t.type, t.color, 'mission');
      v.mission = true;
      v.place(t.at.x, t.at.z, t.at.yaw);
      v.body.sleep();
      const m = this.marker(t.at.x, t.at.z, 0xff9f1c, 2.2, 14, 0.25);
      return { v, m, done: false, stolen: false, spec: t };
    });
    this.zone = this.marker(d.zone.x, d.zone.z, 0x35e37a, d.zone.r, 24, 0.12);
    this.zone.group.visible = false;
    this.zone.hidden = true;
    this.count = 0;
    this.releaseT = [];
  }
  update(dt) {
    const g = this.game, p = g.player, d = this.def;
    let carrying = null;
    for (const it of this.items) {
      if (it.done) continue;
      const v = it.v;
      if (v.wrecked || !v.active) return this.fail('A target vehicle was destroyed');
      it.m.setPos(v.x, v.z);
      it.m.group.position.y = 0;
      if (p.inVehicle === v) {
        carrying = it;
        if (!it.stolen) {
          it.stolen = true;
          g.police.setWanted(Math.max(g.police.wanted, 2));
          g.police.lastKnown.x = p.x; g.police.lastKnown.z = p.z;
          g.hud.toast('The owner called the police! Take it to the garage.', 'warn', 3000);
        }
      }
      if (it.stolen && !p.inVehicle && !it.done) { /* player left it – keep tracking */ }
      const inZone = Math.hypot(v.x - d.zone.x, v.z - d.zone.z) < d.zone.r;
      if (inZone && it.stolen && Math.abs(v.speed) < 3.5) {
        it.done = true;
        this.count++;
        g.economy.add(300, 'collection');
        g.audio.cash();
        g.hud.toast(`Vehicle secured (${this.count}/${this.items.length})  +$300`, 'good', 2500);
        if (p.inVehicle === v) g.vehicles.exit();
        this.removeMarker(it.m);
        this.releaseT.push({ v, t: 1.4 });
      }
    }
    // delayed removal of delivered cars
    for (let i = this.releaseT.length - 1; i >= 0; i--) {
      const r = this.releaseT[i];
      r.t -= dt;
      if (r.t <= 0) {
        if (r.v.driver === null) g.vehicles.remove(r.v);
        this.releaseT.splice(i, 1);
      }
    }
    this.zone.hidden = !carrying;
    this.zone.group.visible = !!carrying;
    if (this.count >= this.items.length) this.complete(0, `${this.count} vehicles delivered`);
  }
  objective() {
    const carrying = this.items.some((i) => !i.done && this.game.player.inVehicle === i.v);
    let distance = Infinity;
    if (carrying) distance = this.distanceTo(this.def.zone.x, this.def.zone.z);
    else for (const { done, v } of this.items) if (!done) distance = Math.min(distance, this.distanceTo(v.x, v.z));
    return {
      title: this.def.name,
      lines: [carrying ? 'Deliver the vehicle to the garage yard' : 'Steal the marked vehicles', `Delivered ${this.count}/${this.items.length}`],
      timer: null,
      distance: Number.isFinite(distance) ? distance : null,
    };
  }
  blips() {
    const out = [];
    for (const it of this.items) if (!it.done) out.push({ x: it.v.x, z: it.v.z, color: '#ff9f1c', label: 'Target', pulse: true });
    if (!this.zone.hidden) out.push({ x: this.def.zone.x, z: this.def.zone.z, color: '#35e37a', label: 'Garage', pulse: true });
    return out;
  }
  cleanup() {
    super.cleanup();
    const g = this.game;
    for (const it of this.items) {
      it.v.mission = false;
      if (it.done) continue;
      if (g.player.inVehicle === it.v) continue;
      it.v.role = 'parked';
    }
    for (const r of this.releaseT) if (r.v.driver === null) g.vehicles.remove(r.v);
    this.releaseT = [];
  }
}

class Escape extends Base {
  start() {
    const g = this.game, d = this.def;
    this.car = g.vehicles.create('sports', 0x2c3e50, 'mission');
    this.car.mission = true;
    this.car.place(d.car.x, d.car.z, d.car.yaw);
    this.car.body.sleep();
    this.m = this.marker(d.car.x, d.car.z, 0x3ca8ff, 3, 20);
    this.left = d.limit;
    this.engaged = false;
    g.police.reset();
    g.police.setWanted(3);
    g.police.lastKnown.x = g.player.x; g.police.lastKnown.z = g.player.z;
    g.police.graceT = 0;
  }
  update(dt) {
    const g = this.game, p = g.player;
    this.left -= dt;
    this.timer = this.left;
    if (this.left <= 0) return this.fail('The police have you cornered');
    if (this.m && !this.car.wrecked) this.m.setPos(this.car.x, this.car.z);
    if (p.inVehicle === this.car) { if (this.m) { this.removeMarker(this.m); this.m = null; } }
    if (g.police.wanted >= 3) this.engaged = true;
    if (this.engaged && g.police.wanted === 0 && this.t > 3) return this.complete(Math.floor(this.left) * 5, 'You lost the cops!');
    this.t += dt;
    if (g.police.wanted === 0 && !this.engaged) g.police.setWanted(3);
  }
  objective() {
    const inCar = this.game.player.inVehicle === this.car;
    return {
      title: this.def.name,
      lines: [inCar || this.game.player.inVehicle ? `Lose the police (wanted ${this.game.police.wanted}★)` : 'Get in the getaway car!'],
      timer: this.left,
      distance: this.game.player.inVehicle ? null : this.distanceTo(this.car.x, this.car.z),
    };
  }
  blips() {
    return this.m ? [{ x: this.car.x, z: this.car.z, color: '#3ca8ff', label: 'Getaway car', pulse: true }] : [];
  }
  cleanup() {
    super.cleanup();
    this.car.mission = false;
    if (this.game.player.inVehicle !== this.car) this.car.role = 'parked';
  }
}

class CoastMission extends Base {
  start() {
    const cp = this.sys.checkpoint;
    const resume = cp?.id === this.def.id && Number.isInteger(cp.stage) && this.def.stages[cp.stage];
    this.stage = resume ? cp.stage : 0;
    this.left = resume && Number.isFinite(cp.left) ? Math.min(this.def.limit, Math.max(55,cp.left)) : this.def.limit;
    this.integrity = resume && Number.isFinite(cp.integrity) ? Math.min(100,Math.max(35,cp.integrity)) : 100;
    this.beginStage();
    if (this.def.fragile) {
      this.unsubscribe = this.game.events.on('vehicleImpact', (v, dv) => {
        if (this.stage < 1 || v !== this.game.player.inVehicle || dv <= 5) return;
        this.integrity = Math.max(0, this.integrity - Math.round((dv - 5) * 4));
        this.game.hud.toast('Cooler integrity ' + this.integrity + '%', 'warn', 1200);
      });
    }
  }

  beginStage() {
    const stage = this.def.stages[this.stage];
    this.remaining = [stage].flat().map(stop => ({
      ...stop, marker: this.marker(stop.x, stop.z, stop.mode === 'walk' ? 0x49edb2 : 0x4daaff, stop.radius, 16, 0.18),
    }));
    this.pickTarget();
  }

  pickTarget() {
    const distance = p => this.distanceTo(p.x, p.z);
    this.remaining.sort((a, b) => distance(a) - distance(b));
    this.hold = 0;
  }

  update(dt) {
    this.left -= dt;
    if (this.left <= 0) return this.fail('Time ran out');
    if (this.integrity <= 0) return this.fail('The refrigerated case broke');
    const v = this.game.player.inVehicle;
    const at = this.remaining.find(p => this.near(p.x, p.z, p.radius));
    if (at && at !== this.remaining[0]) this.pickTarget();
    const p = this.remaining[0];
    const ready = at && (!this.def.bus || v?.typeId==='bus') && (p.mode === 'walk' ? !v : v && (p.mode === 'park'
      ? Math.hypot(v.speed, v.latSpeed || 0) < 1 : v.speedKmh >= (p.minSpeed || 0)));
    if (!ready) {
      this.hold = 0;
      if (at && v && p.minSpeed && !this.missed) {
        this.missed = true;
        this.game.hud.toast('Too slow. Turn around for another pass.', 'warn', 2000);
      }
      if (!at) this.missed = false;
      return;
    }
    this.hold += dt;
    if (this.hold < (p.hold || 0)) return;
    this.game.audio.checkpoint();
    this.removeMarker(p.marker);
    this.remaining.shift();
    if (this.remaining.length) this.pickTarget();
    else if (++this.stage < this.def.stages.length) {
      this.sys.checkpoint = {id:this.def.id, stage:this.stage, left:this.left, integrity:this.integrity};
      this.beginStage();
      this.game._autosaveT = 45;
      this.game.hud.toast('Checkpoint reached · Stage '+(this.stage+1),'good',1500);
    }
    else {
      if (this.def.effect) this.game.city.landmarks[this.def.effect]();
      const bonus = this.def.fragile ? this.integrity * 6 : Math.floor(this.left) * 4;
      this.complete(bonus, this.def.fragile ? this.integrity + '% intact' : Math.floor(this.left) + 's to spare');
      return;
    }
    this.game.hud.subtitle(this.remaining[0].label, 2800);
  }

  objective() {
    const p = this.remaining[0];
    let hint = p.mode === 'walk' ? 'On foot' : p.mode === 'park' ? 'Come to a full stop' : 'Drive through';
    if (this.hold) hint = 'Hold position · ' + Math.floor(100 * this.hold / p.hold) + '%';
    else if (this.remaining.length > 1) hint += ' · Any order';
    if (this.def.bus && this.game.player.inVehicle?.typeId!=='bus') hint='Return to the bus';
    if (this.def.fragile && this.stage) hint += ' · Case ' + this.integrity + '%';
    return { title: this.def.name, lines: [(this.stage + 1) + '/' + this.def.stages.length + ' · ' + p.label, hint],
      timer: this.left, distance: this.distanceTo(p.x, p.z) };
  }

  blips() {
    return this.remaining.map(p => ({ x: p.x, z: p.z, color: p.mode === 'walk' ? '#49edb2' : '#4daaff',
      label: p.label, pulse: true, onFoot: p.mode === 'walk' }));
  }

  cleanup() {
    this.unsubscribe?.();
    super.cleanup();
  }
}

class LastFerryMission extends Base {
  start() {
    const cp = this.sys.checkpoint;
    const resume = cp?.id === this.def.id && (cp.route === 'bus' || cp.route === 'boat');
    this.route = resume ? cp.route : null;
    this.stage = resume && Number.isInteger(cp.stage) ? cp.stage : 0;
    this.left = resume && Number.isFinite(cp.left) ? Math.min(this.def.limit, Math.max(45, cp.left)) : this.def.limit;
    this.totalPassengers = this.def.totalPassengers || 6;
    this.completedStopIds = new Set(resume && Array.isArray(cp.completedStopIds) ? cp.completedStopIds : []);
    this.rescuedPassengers = resume && Number.isFinite(cp.rescuedPassengers)
      ? clamp(cp.rescuedPassengers, 0, this.totalPassengers)
      : 0;
    this.remainingPassengers = Math.max(0, this.totalPassengers - this.rescuedPassengers);
    this.hold = 0;
    this.inBoat = false;
    this.boatSpeed = 0;
    this.boatGroup = null;
    this._setupStageTargets();
    if (this.route === 'boat' && this.stage < 2) {
      const dock = this.stage === 0 ? this.def.routes.boat.board : this.def.routes.boat.dropoff;
      this._boardMissionBoat(dock.x, dock.z + 6, Math.PI / 2);
    }
  }

  _saveCheckpoint() {
    this.sys.checkpoint = {
      id: this.def.id,
      route: this.route,
      stage: this.stage,
      left: this.left,
      rescuedPassengers: this.rescuedPassengers,
      remainingPassengers: this.remainingPassengers,
      completedStopIds: [...this.completedStopIds],
    };
    this.game._autosaveT = 45;
  }

  _setupStageTargets() {
    this.cleanupMarkersOnly();
    this.targets = [];
    if (!this.route) {
      // Stage 0 before route lock: show Coastliner pickups + Wet Dock boat boarding
      for (const s of this.def.routes.bus.pickups) {
        if (this.completedStopIds.has(s.id)) continue;
        this.targets.push({ ...s, routeType: 'bus', marker: this.marker(s.x, s.z, 0x4daaff, s.radius, 18, 0.22) });
      }
      const b = this.def.routes.boat.board;
      this.targets.push({ ...b, routeType: 'boat_board', marker: this.marker(b.x, b.z, 0x49edb2, b.radius, 18, 0.25) });
      return;
    }

    const cfg = this.def.routes[this.route];
    if (this.stage === 0) {
      for (const s of cfg.pickups) {
        if (this.completedStopIds.has(s.id)) continue;
        this.targets.push({ ...s, routeType: this.route, marker: this.marker(s.x, s.z, 0x4daaff, s.radius, 18, 0.22) });
      }
      if (!this.targets.length) {
        this.stage = 1;
      }
    }
    if (this.stage === 1) {
      const d = cfg.dropoff;
      this.targets.push({ ...d, routeType: this.route, marker: this.marker(d.x, d.z, 0xffd23c, d.radius, 20, 0.24) });
    } else if (this.stage === 2) {
      const c = cfg.confirm;
      this.targets.push({ ...c, routeType: 'walk', marker: this.marker(c.x, c.z, 0x49edb2, c.radius, 16, 0.24) });
    }
  }

  cleanupMarkersOnly() {
    for (const m of this.markers) m.remove();
    this.markers = [];
  }

  _boardMissionBoat(x = 105, z = 274, yaw = -Math.PI / 2) {
    this.inBoat = true;
    this.boatSpeed = 0;
    const p = this.game.player;
    p.x = x; p.z = z; p.yaw = yaw;
    p.setVisible?.(false);
    if (this.game.scene && !this.boatGroup) {
      const g = new THREE.Group();
      const hull = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.85, 5.4),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 }),
      );
      hull.position.y = 0.35;
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(2.16, 0.24, 5.2),
        new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4 }),
      );
      trim.position.y = 0.65;
      g.add(hull, trim);
      g.position.set(x, 0, z);
      g.rotation.y = yaw;
      this.game.scene.add(g);
      this.boatGroup = g;
    }
  }

  _disembarkMissionBoat(x = -175, z = 260) {
    this.inBoat = false;
    const p = this.game.player;
    p.x = x; p.z = z;
    p.setVisible?.(true);
    if (this.boatGroup && this.game.scene) {
      this.game.scene.remove(this.boatGroup);
      this.boatGroup = null;
    }
  }

  _stepBoatControls(dt) {
    if (!this.inBoat) return;
    const p = this.game.player;
    const i = this.game.input;
    const key = (k) => (i?.isActionDown ? Number(i.isActionDown(k)) : 0);
    const throttle = key('forward') - key('back');
    const turn = key('left') - key('right');
    this.boatSpeed = clamp(this.boatSpeed + throttle * 18 * dt - this.boatSpeed * 1.4 * dt, -8, 24);
    p.yaw += turn * 1.75 * dt;
    const nx = p.x + Math.sin(p.yaw) * this.boatSpeed * dt;
    const nz = p.z + Math.cos(p.yaw) * this.boatSpeed * dt;
    const waterOk = !this.game.layout?.waterDepthAt || this.game.layout.waterDepthAt(nx, nz) > 0.4 || nz >= 265;
    if (waterOk && Math.abs(nx) < 680 && nz < 465) {
      p.x = nx; p.z = nz;
    } else {
      this.boatSpeed *= -0.25;
    }
    if (this.boatGroup) {
      this.boatGroup.position.set(p.x, Math.sin(this.game.time * 2.5) * 0.08, p.z);
      this.boatGroup.rotation.y = p.yaw;
    }
  }

  update(dt) {
    this.left -= dt;
    this.timer = this.left;
    if (this.left <= 0) return this.fail('Time ran out');
    this._stepBoatControls(dt);

    const v = this.game.player.inVehicle;
    const activeTarget = this.targets.find((t) => this.near(t.x, t.z, t.radius));
    if (!activeTarget) {
      this.hold = 0;
      return;
    }

    if (activeTarget.routeType === 'boat_board') {
      // Ordinary car cannot satisfy boat boarding; must be on foot at the wet dock
      if (v) {
        this.hold = 0;
        return;
      }
      this.route = 'boat';
      this._boardMissionBoat(activeTarget.x, activeTarget.z + 6, -Math.PI / 2);
      this.game.audio.checkpoint();
      this._saveCheckpoint();
      this._setupStageTargets();
      this.game.hud.toast('Mission boat boarded · Rescue commuters along the piers', 'good', 2000);
      return;
    }

    let ready = false;
    if (activeTarget.routeType === 'bus') {
      ready = v?.typeId === 'bus' && Math.hypot(v.speed || 0, v.latSpeed || 0) < 1.2;
    } else if (activeTarget.routeType === 'boat') {
      ready = this.inBoat && !v;
    } else if (activeTarget.routeType === 'walk') {
      ready = !v && !this.inBoat;
    }

    if (!ready) {
      this.hold = 0;
      return;
    }

    this.hold += dt;
    if (this.hold < (activeTarget.hold || 0)) return;
    this.hold = 0;
    this.game.audio.checkpoint();
    this.removeMarker(activeTarget.marker);
    this.targets = this.targets.filter((t) => t !== activeTarget);

    if (this.stage === 0) {
      if (!this.route) this.route = 'bus';
      if (!this.completedStopIds.has(activeTarget.id)) {
        this.completedStopIds.add(activeTarget.id);
        this.rescuedPassengers = Math.min(this.totalPassengers, this.rescuedPassengers + (activeTarget.passengers || 0));
        this.remainingPassengers = Math.max(0, this.totalPassengers - this.rescuedPassengers);
      }
      if (!this.targets.length) {
        this.stage = 1;
      }
      this._saveCheckpoint();
      this._setupStageTargets();
      this.game.hud.toast(`Rescued ${this.rescuedPassengers}/${this.totalPassengers} passengers`, 'good', 1600);
      return;
    }

    if (this.stage === 1) {
      if (this.route === 'boat') this._disembarkMissionBoat(-175, 260);
      this.stage = 2;
      this._saveCheckpoint();
      this._setupStageTargets();
      this.game.hud.toast('Checkpoint reached · Confirm shelter check-in', 'good', 1500);
      return;
    }

    if (this.def.effect) this.game.city.landmarks[this.def.effect]();
    this.complete(Math.floor(this.left) * 4, `${this.rescuedPassengers} rescued (${this.def.routes[this.route].label})`);
  }

  objective() {
    const t = this.targets[0];
    if (!t) return { title: this.def.name, lines: ['Complete rescue'], timer: this.left };
    let hint = `Rescued ${this.rescuedPassengers}/${this.totalPassengers}`;
    if (t.routeType === 'boat_board' && this.game.player.inVehicle) hint = 'Exit car to board mission boat at wet dock';
    else if (t.routeType === 'bus' && this.game.player.inVehicle?.typeId !== 'bus') hint = 'Requires Coastliner bus (or take wet dock boat)';
    return {
      title: this.def.name,
      lines: [t.label, hint],
      timer: this.left,
      distance: this.distanceTo(t.x, t.z),
    };
  }

  blips() {
    return this.targets.map((t) => ({
      x: t.x, z: t.z,
      color: t.routeType === 'walk' || t.routeType === 'boat_board' ? '#49edb2' : '#4daaff',
      label: t.label, pulse: true, onFoot: t.routeType === 'walk',
    }));
  }

  cleanup() {
    if (this.inBoat) this._disembarkMissionBoat(this.game.player.x, Math.min(this.game.player.z, 260));
    super.cleanup();
  }
}

const TYPES = { coast: CoastMission, lastferry: LastFerryMission, delivery: Delivery, taxi: Taxi, race: Checkpoints, checkpoints: Checkpoints, collect: Collect, escape: Escape };

/** Mission registry, lifecycle (start / complete / fail / restart) and progress. */
export class MissionSystem {
  constructor(game) {
    this.game = game;
    this.defs = buildMissionDefs(game.layout);
    this.bonusDefs = [lastFerryMission()];
    this.active = null;
    this.last = null;
    this.progress = {};
    this.startMarkers = [];
    this.bonusMarkers = new Map();
  }

  init() {
    for (const d of this.defs) {
      const m = this.game.markers.create({ x: d.start.x, z: d.start.z, color: 0xffd23c, radius: 2.8, height: 22, opacity: 0.22, beam: d.id !== 'solara' && !d.bus && !d.rivals });
      this.startMarkers.push({ def: d, marker: m });
    }
    this.setStartMarkersVisible(true);
  }

  def(id) { return this.defs.find((d) => d.id === id) || this.bonusDefs.find((d) => d.id === id); }
  prog(id) { return this.progress[id] || { completed: false, best: null, count: 0 }; }
  isBonusUnlocked(idOrDef) {
    const id = typeof idOrDef === 'string' ? idOrDef : idOrDef?.id;
    if (id === 'lastferry') return !!this.prog('coastliner').completed;
    return true;
  }
  isBonusVisible(def) {
    return !!def?.bonus && this.isBonusUnlocked(def) && (!this.prog(def.id).completed || this.replay === def);
  }

  get next() { return this.defs.find(d => !this.progress[d.id]?.completed) || this.replay; }

  selectReplay(id) {
    const def = this.def(id);
    if (!def || this.active) return false;
    if (def.bonus && !this.isBonusUnlocked(def)) return false;
    if (!def.bonus && this.defs.some(d=>!this.progress[d.id]?.completed)) return false;
    this.replay = def;
    this.checkpoint = null;
    this.setStartMarkersVisible(true);
    this.game.waypoint = {...def.start};
    return true;
  }

  canStart(def) {
    if(this.game.services?.job||this.game.excursions?.active)return {ok:false,msg:'Finish your current activity first'};
    if (!def) return { ok:false, msg:'Follow the current mission first' };
    if (def.bonus && !this.isBonusUnlocked(def)) return { ok:false, msg:'Complete Coastliner 02 first' };
    if (!def.bonus && def !== this.next) return { ok:false, msg:'Follow the current mission first' };
    const g = this.game;
    if (this.active) return { ok: false, msg: 'Finish or abort your current mission first' };
    if (def.rivals && g.vehicles.list.some(v=>v.active && v!==g.player.inVehicle &&
      Math.hypot(v.x-def.start.x,v.z-def.start.z)<5)) return {ok:false,msg:'Clear the starting line first'};
    if (def.bus && g.player.inVehicle?.typeId!=='bus') return {ok:false,msg:'Choose Drive bus in City life first'};
    if (def.needsVehicle && !g.player.inVehicle) return { ok: false, msg: 'You need a vehicle for this mission' };
    return { ok: true };
  }

  start(id) {
    const def = this.def(id);
    const c = this.canStart(def);
    const g = this.game;
    if (!c.ok) { g.hud.toast(c.msg, 'warn', 2200); g.audio.error(); return false; }
    g.waypoint = null;
    this.intro = 0;
    this.last = def;
    this.startCar = def.travel ? g.player.inVehicle : null;
    const M = TYPES[def.type];
    this.active = new M(this, def);
    this.setStartMarkersVisible(false);
    this.active.start();
    if (g.camera && !g.input?.touch && !g.player.inVehicle?.speed && !this.checkpoint &&
        !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) this.intro = 2.4;
    g.hud.banner(def.name, def.brief, 'info', 3800);
    g.hud.subtitle(def.brief, 4800);
    g.audio.checkpoint();
    g.events.emit('missionStart', def);
    return true;
  }

  setStartMarkersVisible(v) {
    const next = v && this.next;
    for (const s of this.startMarkers) s.marker.hidden = s.def !== next;
    for (const b of this.bonusDefs) {
      const show = !!v && this.isBonusVisible(b);
      let bm = this.bonusMarkers.get(b.id);
      if (show && !bm) {
        bm = this.game.markers.create({ x: b.start.x, z: b.start.z, color: 0x38bdf8, radius: 2.8, height: 18, opacity: 0.24, beam: true });
        this.bonusMarkers.set(b.id, bm);
        if (b.id === 'lastferry' && !this.dockContact && this.game.scene && this.game.layout) {
          const contact = new Pedestrian(this.game, {
            shirt: 0x1d4ed8, pants: 0x1e293b, hat: 'cap', hatColor: 0xf59e0b, style: 'jacket',
          });
          contact.spawn(b.start.x + 1.8, b.start.z + 1.8, 'idle', Math.PI);
          this.dockContact = contact;
        }
      }
      if (bm) bm.hidden = !show;
      if (b.id === 'lastferry' && this.dockContact?.group) {
        this.dockContact.group.visible = show;
      }
    }
  }

  // Only road starts are eligible for travel. Preserve the current vehicle and ownership.
  travelTo(def, retry = false) {
    if (!def || def !== this.next || this.game.services?.job || this.game.excursions?.active) return false;
    const g = this.game, p = g.player;
    const v = p.inVehicle || (retry && !this.startCar?.driver && this.startCar);
    if (!v || !g.vehicles.list.includes(v)) return false;
    if (!def.travel || this.active || !p.alive || !v?.isDrivable || g.police.wanted) return false;
    const { x, z, yaw } = def.start;
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    const offset = (def.rivals ? [0] : [0, 6, -6, 12, -12]).find(s => !g.vehicles.list.some(other =>
      other !== v && other.active && Math.hypot(other.x - x - dx * s, other.z - z - dz * s) < 5));
    if (offset == null) return false;
    v.place(x + dx * offset, z + dz * offset, yaw);
    if (!p.inVehicle) g.vehicles.enter(v);
    p.followVehicle(0);
    g.cam.yaw = yaw;
    g.cam.snap = true;
    if (g.state === 'paused') g.resume();
    return this.start(def.id);
  }

  restart() {
    const def = this.last;
    if (!def) return;
    if (def.bonus ? !this.isBonusUnlocked(def) : def !== this.next) return;
    if (this.active) this.abort(true);
    if (def.bus) return this.game.life.driveBus(true);
    if (def.travel && this.travelTo(def, true)) return;
    const g = this.game;
    if (g.state === 'paused') g.resume();
    this.start(def.id);
  }

  abort(silent = false) {
    if (!this.active) return;
    this.active.cleanup();
    this.active = null;
    this.setStartMarkersVisible(true);
    this.game.hud.setObjective(null);
    if (!silent) this.game.hud.toast('Mission aborted', 'warn', 1800);
  }

  complete(m, bonus = 0, detail = '') {
    if (!m || this.active !== m) return;
    const g = this.game, d = m.def;
    const pr = this.prog(d.id);
    const first = !pr.completed;
    if(d.id==='lastferry'&&first)g.harbor?.story.resolve(m.route);
    const base = Math.round(d.reward * (first ? 1 : 0.6));
    const total = base + bonus;
    if (m.grid) {
      pr.wins=(pr.wins || 0)+(m.grid.position===1 ? 1 : 0);
      pr.bestPlace=Math.min(pr.bestPlace || 3,m.grid.position);
    }
    pr.completed = true;
    pr.count = (pr.count || 0) + 1;
    const t = m.def.limit ? m.def.limit - (m.left ?? 0) : null;
    if (t != null && (pr.best == null || t < pr.best)) pr.best = Math.round(t * 10) / 10;
    this.progress[d.id] = pr;
    this.checkpoint = this.replay = null;
    g.economy.add(total, 'mission');
    for(const id of g.excursions?.owned || [])g.economy.add(Math.round(venues[id][1]*.05),'rent');
    g.economy.stats.missionsDone++;
    g.audio.missionComplete();
    g.hud.banner('MISSION PASSED', `${d.name} — ${fmtMoney(total)}${detail ? '  ·  ' + detail : ''}`, 'good', 5000);
    m.cleanup();
    this.active = null;
    this.setStartMarkersVisible(true);
    g.hud.setObjective(null);
    if (d.type === 'escape') g.police.setWanted(0);
    g.events.emit('missionComplete', d);
    g.saveGame(true);
  }

  fail(m, reason) {
    const g = this.game;
    if(m.def.id==='lastferry'&&!this.prog(m.def.id).completed)g.harbor?.story.resolve('failed');
    g.audio.missionFail();
    m.cleanup();
    this.active = null;
    this.setStartMarkersVisible(true);
    g.hud.setObjective(null);
    g.ui.showMissionFail(m.def, reason);
    g.events.emit('missionFail', m.def);
  }

  update(dt) {
    const g = this.game;
    if (!this.active) {
      this.checkStartInteract();
      return;
    }
    if (this.intro > 0) {
      const i = g.input;
      if (['forward','back','left','right','attack','jump'].some(key=>i.isActionDown(key))) this.intro=0;
      else { this.intro -= dt; return; }
    }
    this.active.update(dt);
    if (this.active) g.hud.setObjective(this.active.objective());
  }

  checkStartInteract() { /* handled by Game interaction system */ }

  /** Returns the start-marker definition near the player (for E prompt). */
  nearbyStart() {
    if (this.active) return null;
    const p = this.game.player;
    const d = this.next;
    if (d && Math.hypot(d.start.x - p.x, d.start.z - p.z) < 3.6) return d;
    for (const b of this.bonusDefs) {
      if (!this.isBonusVisible(b)) continue;
      if (Math.hypot(b.start.x - p.x, b.start.z - p.z) < 3.6) return b;
    }
    return null;
  }

  getBlips() {
    if (this.active) return this.active.blips();
    const d = this.next;
    return d ? [{ x: d.start.x, z: d.start.z, color: '#ffd23c', label: d.name, icon: d.icon, kind: 'mission' }] : [];
  }

  onPlayerDown() {
    if (this.active) this.active.onPlayerDown();
  }
  onEnterVehicle() {}
  onExitVehicle() {}

  toJSON() {
    return this.progress;
  }
  fromJSON(d) {
    this.progress = d || {};
    this.setStartMarkersVisible(!this.active);
  }
}
export const _clamp = clamp;
