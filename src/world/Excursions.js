import { RoadActivity } from './Underground.js';
import { fly, resetFlight, showApron, fleetReady, preloadFleet, fleetModel, applyFleetDetail } from './Flight.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { villagePier } from './Village.js';
import { CharacterModel } from '../player/CharacterModel.js';
import { bindingLabel } from '../core/Input.js';
import { RUNWAY } from './CityLayout.js';

export const venues = {house:['Sunset house',1200],mall:['Pier market',4500],cafe:['Marina café',2200]};
export const rentals = {boat:'Speedboat',ski:'Jet ski',plane:'Seaplane',heli:'Helicopter'};
export const MARINA_BERTHS = {
  boat: { id: 'boat', x: 113.5, z: 284, yaw: Math.PI, name: 'Speedboat' },
  ski: { id: 'ski', x: 122.5, z: 284, yaw: Math.PI, name: 'Jet ski' },
};

/**
 * Shared ocean wave height matching the vertex displacement in Assets.js (m.water):
 *   baseY (0.09) + sin(x * 0.11 + t * 1.45) * cos(z * 0.09 + t * 1.1) * 0.065 * clamp(depth / 8, 0, 1)
 */
export function sampleWaterSurface(x, z, t, depth = 8) {
  const wDepth = clamp(depth / 8, 0, 1);
  return 0.09 + Math.sin(x * 0.11 + t * 1.45) * Math.cos(z * 0.09 + t * 1.1) * 0.065 * wDepth;
}
const clamp=THREE.MathUtils.clamp;
const cream=0xfff1cf,blue=0x285468,teal=0x22aeac,red=0xe35039,gold=0xf6b849;

let _boatTemplate = null;
let _cafeTemplate = null;
let _loadingAssets = false;
function preloadExcursionModels() {
  if (_loadingAssets || typeof window === 'undefined' || typeof fetch === 'undefined') return;
  _loadingAssets = true;
  preloadFleet();
  const loader = new GLTFLoader();
  loader.loadAsync('assets/models/coastal-speedboat.glb').then((g) => { _boatTemplate = g.scene; }).catch(() => {});
  loader.loadAsync('assets/models/waterfront-cafe.glb').then((g) => { _cafeTemplate = g.scene; }).catch(() => {});
}

export class Excursions {
  constructor(g){
    this.g=g;
    this.owned=new Set();
    this.entrances={};
    for(const b of g.layout.buildings){
      const home=b.kind==='house';
      if(!home && !(b.y0===0 && b.storefront && b.w>=11))continue;
      const id=home?'house':b.w>=22?'mall':'cafe';
      const x=b.x+(home?b.w*.18:0),z=b.z+b.d/2+1.7;
      if(g.layout.insideBuilding(x,z,.65)||g.layout.inWater(x,z))continue;
      const old=this.entrances[id];
      if(!old||Math.hypot(x,z-180)<Math.hypot(old.x,old.z-180))
        this.entrances[id]={x,z,id,key:'venue',label:'Enter '+venues[id][0],building:b};
    }
    this.towers=g.layout.buildings.filter(b=>b.h>73);
    this.boxGeo=new THREE.BoxGeometry();
    this.palette=new Map();
    this.root=new THREE.Group();
    this.avatar=new CharacterModel(g.assets);
    this.server=new CharacterModel(g.assets,{skin:0xc68a64,hair:0x2b1d14,shirt:0x1e8e8e,pants:0x243442,shoes:0x181c22,style:'tee',hairStyle:'short'});
    this.patron=new CharacterModel(g.assets,{skin:0xe0ac86,hair:0x3c2818,shirt:0xf4a261,pants:0x2f4d80,shoes:0x202020,style:'tank',hairStyle:'long'});
    this.cafeDoor=null;
    this.cafeOrderCd=0;
    this.boatProp=null;
    this.boatHelm=null;
    this.boatPitch=0;
    this.boatRoll=0;
    this.mooredCraft = new Map();
    for (const [id, b] of Object.entries(MARINA_BERTHS)) {
      this.mooredCraft.set(id, { id, x: b.x, z: b.z, yaw: b.yaw, hull:100, moored: true, mesh: null });
    }
    this.label=document.createElement('div');
    this.label.style.cssText='position:fixed;top:8%;left:50%;transform:translateX(-50%);padding:10px 18px;border-radius:12px;background:#102335ed;color:white;pointer-events:none;text-align:center;font:600 14px system-ui;z-index:5';
    preloadExcursionModels();
  }

  get focusLocation() {
    if (!this.active) return null;
    if(this.road)return this.road.pose;
    if (this.indoor) return this.entrances[this.active] || null;
    return { x: this.body.position.x, z: this.body.position.z, yaw: this.yaw };
  }

  nearby(p){
    for(const spot of Object.values(this.entrances))
      if(Math.hypot(spot.x-p.x,spot.z-p.z)<3.1)return spot;
  }
  reset(owned){
    this.exit();
    for (const craft of this.mooredCraft.values()) {
      Object.assign(craft,MARINA_BERTHS[craft.id],{moored:true,hull:100});
      if (craft.mesh) {
        craft.mesh.removeFromParent();
        craft.mesh = null;
      }
    }
    this.owned=new Set(Object.keys(venues).filter(k=>Array.isArray(owned)&&owned.includes(k)));
  }
  buy(id){
    if(!venues[id]||this.owned.has(id)||!this.g.economy.spend(venues[id][1]))return;
    this.owned.add(id);
    this.g.saveGame(true);
  }
  box(parent,x,y,z,w,h,d,color){
    if(!this.palette.has(color))this.palette.set(color,new THREE.MeshStandardMaterial({color}));
    const mesh=new THREE.Mesh(this.boxGeo,this.palette.get(color));
    mesh.scale.set(w,h,d);
    mesh.position.set(x,y,z);
    parent.add(mesh);
    return mesh;
  }
  /** Multi-point wave elevation helper sampling the same waves as visible ocean water. */
  waveHeight(x, z, t) {
    const depth = this.g?.layout?.waterDepthAt ? this.g.layout.waterDepthAt(x, z) : 8;
    return sampleWaterSurface(x, z, t, depth);
  }

  _buildCraftVisual(parent, id, includeAvatar = true) {
    const box = (...args) => this.box(parent, ...args);
    const jet = id === 'ski';
    if(jet){
      const model=fleetModel(id);
      if(model){
        parent.add(model);
        if(includeAvatar){
          this.model=model;
          this.boatHelm=model.getObjectByName('Handlebars');
          parent.add(this.avatar.group);
          this.avatar.group.position.set(0,.19,-.39);
          this.avatar.group.rotation.y=0;
        }
        return;
      }
    }
    if (id === 'boat' && _boatTemplate) {
      const hull = _boatTemplate.clone(true);
      parent.add(hull);
      hull.traverse((o) => {
        if (o.name === 'Propeller') this.boatProp = o;
        else if (o.name === 'SteeringWheel') this.boatHelm = o;
      });
      if (includeAvatar) {
        parent.add(this.avatar.group);
        this.avatar.group.position.set(0.36, 0.36, -0.34);
        this.avatar.group.rotation.y = 0;
      }
      return;
    }
    box(0, .1, 0, jet ? 1 : 2.2, .55, jet ? 2.6 : 5, jet ? gold : teal);
    box(0, .52, jet ? .6 : 1.55, jet ? .8 : 2, .48, jet ? .8 : 1.7, cream);
    box(0, .92, jet ? .46 : .87, jet ? .72 : 1.93, .4, .15, blue).rotation.x = -.32;
    box(0, .45, -.44, jet ? .51 : 1.8, .3, 1.15, blue);
    if (includeAvatar) {
      parent.add(this.avatar.group);
      this.avatar.group.position.set(0, .17, -.4);
      this.avatar.group.rotation.y = 0;
    }
  }

  syncWorldCraft(time = 0) {
    if (!this.g?.scene) return;
    showApron(this);
    for (const craft of this.mooredCraft.values()) {
      const hide = this.active === craft.id;
      if (craft.id==='ski' && craft.mesh && !craft.mesh.getObjectByName('Handlebars') && fleetReady('ski')) {
        craft.mesh.removeFromParent();craft.mesh=null;
      }
      if (!craft.mesh && !hide) {
        const g = new THREE.Group();
        this._buildCraftVisual(g, craft.id, false);
        this.g.scene.add(g);
        craft.mesh = g;
      }
      if (craft.mesh) {
        craft.mesh.visible = !hide;
        const ski=craft.mesh.children.find(m=>m.getObjectByName('Handlebars'));
        if(ski)applyFleetDetail(ski,craft.mesh.position.distanceTo(this.g.camera.position)<60);
        if (!hide) {
          const h = this.waveHeight(craft.x, craft.z, time);
          craft.mesh.position.set(craft.x, h, craft.z);
          craft.mesh.rotation.set(0, craft.yaw, Math.sin(time * 1.4 + craft.x) * 0.025);
        }
      }
    }
  }

  nearestBoardable(p) {
    if (!p || this.active) return null;
    let best = null, bd = 5.4;
    for (const craft of this.mooredCraft.values()) {
      const d = Math.hypot(craft.x - p.x, craft.z - p.z);
      if (d < bd) { bd = d; best = craft; }
    }
    return best;
  }

  isWatercraftActive() {
    return this.active === 'boat' || this.active === 'ski';
  }

  canReturnAtMarina() {
    if (!this.isWatercraftActive()) return false;
    const berth = MARINA_BERTHS[this.active];
    const p = this.body?.position;
    return !!berth && !!p && Math.hypot(p.x - berth.x, p.z - berth.z) <= 8.5;
  }

  isCraftGrounded() {
    if (!this.isWatercraftActive() || !this.g?.layout?.waterDepthAt) return false;
    const p = this.body.position;
    return this.g.layout.waterDepthAt(p.x, p.z) <= 1.05;
  }

  recoverCraft() {
    if (!this.isWatercraftActive()) return false;
    const p = this.body.position;
    const layout = this.g.layout;
    if (!layout?.waterDepthAt) return false;
    for (const r of [3.5, 6, 9, 13]) {
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        const tx = p.x + Math.sin(ang) * r;
        const tz = p.z + Math.cos(ang) * r;
        if (Math.abs(tx) < 680 && tz < 465 && layout.waterDepthAt(tx, tz) > 1.5) {
          p.x = tx; p.z = tz;
          this.speed = 0;
          this.g.hud?.toast('Boat floated clear to deeper water', 'good', 1600);
          return true;
        }
      }
    }
    return false;
  }

  boardCraft(id) {
    const craft = this.mooredCraft.get(id);
    if (!craft) return false;
    return this.start(id, { x: craft.x, z: craft.z, yaw: craft.yaw });
  }

  disembark() {
    if (!this.isWatercraftActive()) return false;
    const g = this.g;
    const p = this.body.position;
    const id = this.active;
    const craft = this.mooredCraft.get(id);
    if (craft) {
      craft.x = p.x; craft.z = p.z; craft.yaw = this.yaw;
      const berth = MARINA_BERTHS[id];
      craft.moored = !!berth && Math.hypot(p.x - berth.x, p.z - berth.z) <= 8.5;
    }

    let exitX = p.x + Math.cos(this.yaw) * 2.1;
    let exitZ = p.z - Math.sin(this.yaw) * 2.1;
    const piers = [g.layout?.beach?.marinaPier, g.layout?.beach?.pier,villagePier].filter(Boolean);
    for (const pier of piers) {
      const clampedZ = clamp(p.z, pier.z0 + 1, pier.z1 - 1);
      if (Math.abs(p.x - pier.x) < pier.w * 0.5 + 6.5 && p.z >= pier.z0 - 2 && p.z <= pier.z1 + 2) {
        exitX = pier.x;
        exitZ = clampedZ;
        break;
      }
    }

    this.exit(false);
    g.player.teleport(exitX, exitZ, this.yaw);
    g.hud?.toast(craft?.moored ? 'Moored and stepped onto the pier' : 'Disembarked · Swim back to climb aboard', 'info', 1800);
    return true;
  }

  returnRental() {
    if (!this.isWatercraftActive()) return false;
    const id = this.active;
    const berth = MARINA_BERTHS[id];
    const craft = this.mooredCraft.get(id);
    if (craft && berth) {
      craft.x = berth.x; craft.z = berth.z; craft.yaw = berth.yaw; craft.moored = true;
    }
    const g = this.g;
    const pier = g.layout?.beach?.marinaPier;
    this.exit(false);
    if (pier) {
      g.player.teleport(pier.x, clamp(berth ? berth.z : 274, pier.z0 + 1, pier.z1 - 1), Math.PI);
    }
    g.hud?.toast(`${rentals[id]} returned to Marina berth`, 'good', 1800);
    return true;
  }
  interior(id){
    this.cafeDoor = null;
    if (id === 'cafe' && _cafeTemplate) {
      const cafe = _cafeTemplate.clone(true);
      this.root.add(cafe);
      cafe.traverse((o) => {
        if (o.name === 'Cafe_Door') this.cafeDoor = o;
      });
      // Warm interior lighting + seated customer + counter server
      const light = new THREE.PointLight(0xffd28e, 14, 18, 1.5);
      light.position.set(0, 3.0, 0.2);
      this.root.add(light);
      this.server.group.position.set(0, 0.12, -2.55);
      this.server.group.rotation.y = 0;
      this.root.add(this.server.group);
      this.patron.group.position.set(-3.2, 0.05, 1.35);
      this.patron.group.rotation.y = Math.PI * 0.5;
      this.root.add(this.patron.group);
      return;
    }
    const end=9;
    const box=(...args)=>this.box(this.root,...args);
    box(0,-.15,(end-9)/2,20,.3,end+9,0xcfac85);
    box(0,2,end,20,4,.3,cream);
    for(const side of [-1,1]){
      box(side*10,2,0,.3,4,18,cream);
      for(let z=-6;z<9;z+=5){
        const x=side*6;
        if(id==='mall'){
          box(x,1,z,3,2,.4,blue);
          for(let i=0;i<3;i++){
            box(x,.25+i*.72,z,3,.09,1.2,cream);
            for(let j=-1;j<2;j++)box(x+j,.5+i*.72,z-.3,.56,.44,.4,[teal,gold,red][(j+i+1)%3]);
          }
        }else if(id==='cafe'){
          box(x,.78,z,2,.12,1.3,cream);
          box(x,.4,z,.3,.8,.3,blue);
          for(const s of [-1,1])box(x,.28,z+s*1.2,1,.56,.6,red);
          box(x,.99,z,.2,.35,.2,teal);
        }else{
          box(x,.3,z,3,.6,1.6,teal);
          box(x,.79,z+.66,3,.57,.3,blue);
          box(x+.8,.8,z,.58,.48,.35,gold);
        }
      }
    }
    {
      box(0,.015,1,5,.03,9,red);
      box(0,2,8.78,5,2.4,.15,blue);
      box(0,2,8.67,.1,2.4,.12,cream);
      if (id === 'cafe') {
        this.server.group.position.set(0, 0, 7.1);
        this.server.group.rotation.y = Math.PI;
        this.root.add(this.server.group);
        this.patron.group.position.set(-6, 0, 0.2);
        this.patron.group.rotation.y = 0;
        this.root.add(this.patron.group);
      }
    }
  }
  craft(id){
    this.boatProp = null;
    this.boatHelm = null;
    const box=(...args)=>this.box(this.body,...args);
    const jet=id==='ski',heli=id==='heli';
    if(this.air){
      this.model=fleetModel(id);
      if(this.model){
        this.body.add(this.model);
        this.rotor=this.model.getObjectByName('Rotor');
        const seat=this.model.getObjectByName('Pilot');
        if(seat){
          seat.add(this.avatar.group);
          this.avatar.group.position.set(0,0,0);
          this.avatar.group.rotation.set(0,0,0);
        }
        return;
      }
      box(0,.9,0,1.95,1.7,4,cream);
      box(0,1.22,1.52,1.9,1.06,1.5,blue);
      box(0,1,-3,.45,.55,4.5,red);
      box(0,1.6,-5,.25,1.6,1.2,red);
      box(0,1,-4.6,3,.13,.8,cream);
      this.rotor=new THREE.Group();
      this.body.add(this.rotor);
      this.rotor.position.set(0,heli?2.17:1,heli?0:2.45);
      this.box(this.rotor,0,0,0,heli?11:2.9,.09,.19,blue);
      if(!heli)box(0,1.74,0,12,.21,1.7,gold);
      for(const s of [-1,1])box(s*.87,-.1,0,.27,.26,4,blue);
    }else if(id==='ski'){
      this._buildCraftVisual(this.body,id);
    }else if (id === 'boat' && _boatTemplate) {
      const hull = _boatTemplate.clone(true);
      this.body.add(hull);
      hull.traverse((o) => {
        if (o.name === 'Propeller') this.boatProp = o;
        else if (o.name === 'SteeringWheel') this.boatHelm = o;
      });
      this.body.add(this.avatar.group);
      this.avatar.group.position.set(0.36, 0.36, -0.34);
      this.avatar.group.rotation.y = 0;
    }else{
      box(0,.1,0,jet?1:2.2,.55,jet?2.6:5,jet?gold:teal);
      box(0,.52,jet?.6:1.55,jet?.8:2,.48,jet?.8:1.7,cream);
      box(0,.92,jet?.46:.87,jet?.72:1.93,.4,.15,blue).rotation.x=-.32;
      box(0,.45,-.44,jet?.51:1.8,.3,1.15,blue);
      this.body.add(this.avatar.group);
      this.avatar.group.position.set(0,.17,-.4);
      this.avatar.group.rotation.y=0;
    }
  }
  orderCafeCoffee() {
    if (this.active !== 'cafe' || this.cafeOrderCd > 0) return false;
    const g = this.g;
    if (!g.economy.spend(12)) {
      g.hud?.toast('Need $12 for harbor coffee', 'warn', 1600);
      return false;
    }
    this.cafeOrderCd = 2.0;
    if(g.harbor)this.label.textContent=g.harbor.story.coffee+' · USE to return';
    g.player.heal(25);
    g.player.stamina = 100;
    g.life?.change?.(6, 2, false);
    g.audio.cash?.();
    g.hud?.toast('Ordered espresso & pastry · +25 HP, +6 Happiness', 'good', 2400);
    return true;
  }
  static CAFE_FURNITURE_BOXES = [
    // Main service counter + espresso bar
    { minX: -3.2, maxX: 3.2, minZ: -3.1, maxZ: -1.25 },
    // Left window table & patron seating
    { minX: -4.0, maxX: -2.0, minZ: 0.35, maxZ: 2.15 },
    // Right window table & chairs
    { minX: 2.0, maxX: 4.0, minZ: 0.35, maxZ: 2.15 },
  ];

  resolveCafeWalk(nx, nz, radius = 0.38) {
    let x = clamp(nx, -4.4, 4.4);
    let z = clamp(nz, -1.1, 4.1);
    for (const box of Excursions.CAFE_FURNITURE_BOXES) {
      const minX = box.minX - radius, maxX = box.maxX + radius;
      const minZ = box.minZ - radius, maxZ = box.maxZ + radius;
      if (x > minX && x < maxX && z > minZ && z < maxZ) {
        const dxL = x - minX, dxR = maxX - x;
        const dzT = z - minZ, dzB = maxZ - z;
        const m = Math.min(dxL, dxR, dzT, dzB);
        if (m === dxL) x = minX;
        else if (m === dxR) x = maxX;
        else if (m === dzT) z = minZ;
        else z = maxZ;
      }
    }
    return { x, z };
  }

  isCafeDoorBlocked() {
    const ent = this.entrances.cafe;
    const vehicles = this.g?.vehicles?.list;
    if (!ent || !vehicles) return false;
    return vehicles.some((v) => v.active && !v.wrecked && Math.hypot(v.x - ent.x, v.z - ent.z) < 2.2);
  }

  start(id, spawnOverride = null){
    const g=this.g;
    if(this.active||!g.life.canTravel)return false;
    g.life.park();
    this.active=id;
    this.room=!!venues[id];
    this.air=id==='plane'||id==='heli';
    this.indoor=this.room||id==='tunnel'||id==='course';
    this.speed=this.yaw=this.elapsed=this.boatPitch=this.boatRoll=0;
    this.model=this.rotor=null;
    this.vertical=0;
    this.delivered=this.cockpit=false;
    this.avatar.setOutfit(g.player.model.outfit);
    this.body=this.room?this.avatar.group:new THREE.Group();
    this.root.add(this.body);
    g.scene.add(this.root);
    if (id === 'cafe' && this.entrances.cafe) {
      const ent = this.entrances.cafe;
      const gy = g.layout?.groundY ? g.layout.groundY(ent.x, ent.z) : 0;
      this.root.position.set(ent.x, gy, ent.z - 4.4);
    } else {
      this.root.position.set(0, this.indoor ? 220 : 0, 0);
    }
    if (spawnOverride&&!this.indoor) {
      this.body.position.set(spawnOverride.x, 0, spawnOverride.z);
      this.yaw = spawnOverride.yaw ?? 0;
    } else {
      this.body.position.set(0, this.air ? .35 : 0, this.air ? RUNWAY.z : this.indoor ? (id === 'cafe' ? 2.8 : -4) : 340);
      if (this.air) this.yaw = Math.PI / 2;
    }
    if(this.air)resetFlight(this);
    if(this.room)this.interior(id);
    if(id==='course'||id==='tunnel')this.road=new RoadActivity(this,spawnOverride);
    else if(id==='ferry'){
      this.box(this.body,0,.27,0,4,1,10,0x176678);
      this.box(this.body,0,1.18,-.4,3.2,1.4,6,0xffce73);
      this.box(this.body,0,1.56,-.4,3.32,.5,6.2,0x265467);
      this.box(this.body,0,2.1,-.4,3.6,.24,6.6,0xfff4cf);
    }else if(!this.room&&id!=='meeting')this.craft(id);
    if(g.state==='paused')g.resume();
    g.player.setVisible(false);
    g.hud.hide();
    this.label.style.top=g.input.touch?'65px':'8%';
    document.body.append(this.label);
    const cafeHint = id === 'cafe' ? ' · Walk to counter & jump to order coffee ($12)' : '';
    const waterHint = this.isWatercraftActive() ? ' · '+(g.input.touch?'CAR':bindingLabel('vehicle'))+' disembark · Hull '+this.mooredCraft.get(id).hull+'%' : '';
    this.label.textContent=(venues[id]?.[0]||rentals[id])+(id==='plane'?' · Accelerate before takeoff':' · Move / steer')+cafeHint+waterHint+(this.air?' · Jump to climb · Crouch to descend':'')+' · '+(g.input.touch?'USE':bindingLabel('interact'))+' to return';
    return true;
  }
  update(dt){
    if(!this.active)return;
    const g=this.g,id=this.active,p=this.body.position;
    const key=k=>Number(g.input.isActionDown(k));
    const throttle=key('forward')-key('back'),turn=key('left')-key('right');
    this.elapsed+=dt;
    if(this.road)return this.road.update(dt);
    if(id==='meeting')return g.harbor.updateMeeting(this);
    if(id==='ferry')return g.harbor.updateFerry(this);
    this.cafeOrderCd = Math.max(0, this.cafeOrderCd - dt);
    if(this.room){
      if (id === 'cafe') {
        const nextPos = this.resolveCafeWalk(p.x + turn * dt * 4, p.z + throttle * dt * 4);
        p.x = nextPos.x;
        p.z = nextPos.z;
      } else {
        p.x=clamp(p.x+turn*dt*4,-4.4,4.4);
        p.z=clamp(p.z+throttle*dt*4,-6,7);
      }
      if(turn||throttle)this.body.rotation.y=Math.atan2(turn,throttle);
      this.avatar.update(dt,{speed:Math.hypot(turn,throttle)*3});
      if (id === 'cafe') {
        this.server.update(dt, { speed: 0, gesture: 'checkWatch' });
        this.patron.update(dt, { drive: true });
        if (this.cafeDoor) {
          const nearDoor = Math.hypot(p.x, p.z - 3.3) < 2.1;
          this.cafeDoor.rotation.y = THREE.MathUtils.damp(this.cafeDoor.rotation.y, nearDoor ? 1.25 : 0, 8, dt);
        }
        if (p.z < 0.2 && Math.abs(p.x) < 2.6 && g.input.wasActionPressed('jump')) {
          this.orderCafeCoffee();
        }
        // Walking out through the street doorway returns cleanly to the sidewalk
        if (p.z >= 3.85 && Math.abs(p.x) < 1.35) {
          if (this.isCafeDoorBlocked()) {
            p.z = 3.55;
            g.hud?.toast('Doorway blocked outside — clear the vehicle or press USE', 'warn', 1600);
          } else {
            this.exit();
            return;
          }
        }
      }
    }else{
      const max={plane:60,heli:34,boat:24,ski:31}[id];
      const prevSpeed = this.speed;
      if(this.air){
        this.avatar.update(dt,{drive:true});
        fly(this,dt,throttle,turn,key('jump')-key('crouch'));
      }else{
        const craft=this.mooredCraft.get(id);
        const limit=max*(.55+.45*craft.hull/100);
        this.speed=THREE.MathUtils.damp(this.speed,throttle*limit*(throttle<0 ? .38 : 1),2,dt);
        this.yaw+=turn*dt*1.65;
        const x=p.x+Math.sin(this.yaw)*this.speed*dt,z=p.z+Math.cos(this.yaw)*this.speed*dt;
        // Shoreline collision check with gentle bounce so boat stays navigable
        if(Math.abs(x)<680&&z<465&&g.layout.waterDepthAt(x,z)>1){p.x=x;p.z=z;}
        else {
          if(Math.abs(this.speed)>6){
            craft.hull=Math.max(0,craft.hull-Math.round(Math.abs(this.speed)));
            this.label.textContent='Hull '+craft.hull+'% · Free repair at Lantern Hill boatyard · USE to return';
          }
          this.speed *= -0.25;
        }

        // Multi-point water surface buoyancy (bow, stern, port, starboard)
        const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
        const stormAmp = 1 + (g.env?.stormF || 0) * 1.4;
        const t = g.time;
        const hBow = this.waveHeight(p.x + sy * 2.1, p.z + cy * 2.1, t) * stormAmp;
        const hStern = this.waveHeight(p.x - sy * 2.1, p.z - cy * 2.1, t) * stormAmp;
        const hPort = this.waveHeight(p.x + cy * 1.0, p.z - sy * 1.0, t) * stormAmp;
        const hStbd = this.waveHeight(p.x - cy * 1.0, p.z + sy * 1.0, t) * stormAmp;
        const avgH = (hBow + hStern + hPort + hStbd) * 0.25;
        p.y = avgH;

        if (this.isCraftGrounded() && key('jump')) {
          this.recoverCraft();
        }

        const accel = (this.speed - prevSpeed) / Math.max(dt, 0.001);
        const bowRise = clamp(-accel * 0.018 - (this.speed / max) * 0.09, -0.18, 0.14);
        const wavePitch = Math.atan2(hStern - hBow, 4.2);
        const targetPitch = clamp(wavePitch + bowRise, -0.26, 0.24);
        const turnRoll = clamp(turn * (this.speed / max) * 0.24, -0.26, 0.26);
        const waveRoll = Math.atan2(hPort - hStbd, 2.0);
        const targetRoll = clamp(waveRoll + turnRoll, -0.32, 0.32);

        this.boatPitch = THREE.MathUtils.damp(this.boatPitch, targetPitch, 5.5, dt);
        this.boatRoll = THREE.MathUtils.damp(this.boatRoll, targetRoll, 5.5, dt);
        this.body.rotation.x = this.boatPitch;
        this.body.rotation.z = this.boatRoll;

        if (this.boatProp) this.boatProp.rotation.z += dt * (4 + Math.abs(this.speed) * 2.6);
        if (this.boatHelm) this.boatHelm.rotation.z = turn * 1.1;

        this.avatar.update(dt,{drive:true});
        // Propeller foam & fading wake trail
        if(Math.abs(this.speed)>2.5&&Math.floor(this.elapsed*12)!==Math.floor((this.elapsed-dt)*12)) {
          const sx = p.x - sy * 2.75, sz = p.z - cy * 2.75;
          g.fx.spray?.(sx + cy * 0.7, avgH + 0.1, sz - sy * 0.7, -sy * 2, -cy * 2, 1);
          g.fx.spray?.(sx - cy * 0.7, avgH + 0.1, sz + sy * 0.7, -sy * 2, -cy * 2, 1);
          if (Math.abs(this.speed) > 7) g.fx.waterSplash?.(sx, avgH + 0.12, sz, clamp(Math.abs(this.speed) / 20, 0.4, 1.2));
        }
      }
      this.body.rotation.y=this.yaw;
    }
    const camera=g.camera,reach=this.air?14:this.room?4.6:7.4;
    const rx = this.root.position.x, ry = this.root.position.y, rz = this.root.position.z;
    camera.position.set(rx+p.x-reach*Math.sin(this.yaw),ry+p.y+(this.air?5:this.room?2.4:3.6),rz+p.z-reach*Math.cos(this.yaw));
    camera.lookAt(rx+p.x,ry+p.y+1,rz+p.z);
    if(this.cockpit&&(this.air||id==='ski')){
      const head=this.model?.getObjectByName('Cockpit');
      if(head)head.getWorldPosition(camera.position);
      else camera.position.set(p.x,p.y+1.6,p.z);
      camera.rotation.set(-this.body.rotation.x,this.yaw+Math.PI,0,'YXZ');
      if(this.model)this.model.visible=false;
      this.avatar.group.visible=false;
    }else{
      if(this.model)this.model.visible=true;
      this.avatar.group.visible=true;
    }
    camera.updateMatrixWorld();
  }
  exit(){
    if(!this.active)return;
    this.road?.finish();
    this.road=null;
    const wasCafe = this.active === 'cafe';
    const cafeEnt = this.entrances.cafe;
    this.avatar.group.visible=true;
    if(this.model)this.model.visible=true;
    this.avatar.group.removeFromParent();
    this.server.group.removeFromParent();
    this.patron.group.removeFromParent();
    this.root.removeFromParent();
    this.root.clear();
    this.root.position.set(0, 0, 0);
    this.label.remove();
    this.label.style.top='8%';
    this.label.style.width='';
    this.label.style.fontSize='14px';
    this.faces=this.lines=null;
    this.active=null;
    this.room=this.air=this.indoor=false;
    this.boatProp=this.boatHelm=this.cafeDoor=null;
    if (wasCafe && cafeEnt && this.g.player?.teleport && !this.isCafeDoorBlocked()) {
      this.g.player.teleport(cafeEnt.x, cafeEnt.z, 0);
    }
    this.g.player.setVisible(true);
    this.g.hud.show();
    this.g.cam.snap=true;
  }
}
