import { CharacterModel } from '../player/CharacterModel.js';
import { bindingLabel } from '../core/Input.js';
import { BAR, CLUB, PIER } from '../world/BeachClub.js';
import { SWIM_DEPTH } from '../world/Waterways.js';
import { DEPOT } from '../world/Transit.js';
import { clamp, dampAngle } from '../utils/math.js';

const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const meter=(n,initial)=>Number.isFinite(n)?clamp(n,0,100):initial;
const lines=[
  'Lia  ·  Remember our first drive down the coast?',
  'Lia  ·  Let’s watch the boats from the marina tonight.',
  'Lia  ·  That DJ at Happiness knows our song.',
  'Lia  ·  I like this. Just the two of us, no hurry.',
];

export function lifeState(data) {
  return {
    happiness:meter(data?.happiness,55),
    bond:meter(data?.bond,60),
    dates:Number.isSafeInteger(data?.dates) && data.dates>0 ? data.dates : 0,
    together:data?.together===true,
  };
}

export class CityLife {
  constructor(game) {
    this.game=game;
    this.lia=new CharacterModel(game.assets,{...game.economy.previewDriver('mira'),
      style:'tank',hairStyle:'long',shirt:0x12bbb1,pants:0xf7e5cb,hair:0x23161a});
    this.badge=document.getElementById('hud-life');
    this.reset();
  }
  reset(save) {
    this.state=lifeState(save);
    this.dancing=false;
    this.danceTime=this.cooldown=this.dialog=0;
    this.beat=-1;
    this.detach();
    this.refresh();
  }
  detach() {
    const group=this.lia.group;
    group.removeFromParent();
    group.visible=false;
    this.dancing=false;
  }
  toJSON(){return {...this.state};}

  refresh() {
    const s=this.state;
    this.badge.textContent=bindingLabel('life')+'   City life   ♥ '+Math.round(s.happiness)+(s.together?'  ·  Lia':'');
  }
  change(mood,bond,date=false) {
    const s=this.state;
    s.happiness=clamp(s.happiness+mood,0,100);
    if(s.together) {
      s.bond=clamp(s.bond+bond,0,100);
      if(date)s.dates++;
    }
    this.refresh();
  }
  invite() {
    this.state.together=!this.state.together;
    if(!this.state.together){this.stopDance();this.detach();}
    this.refresh();
    if(this.state.together)this.follow(0);
    this.game.hud.subtitle(this.state.together?'Lia  ·  Where are we going today?':'Lia  ·  See you at home!',3200);
  }
  stopDance() {
    if(!this.dancing)return;
    this.dancing=false;
    this.game.combat.refreshWeaponState();
  }
  toggleDance() {
    const g=this.game,p=g.player;
    if(p.inVehicle)return g.hud.toast('Step out to dance','info',1700);
    if(this.dancing)return this.stopDance();
    if(!p.alive || !p.grounded)return;
    p.crouch=false;
    p.model.setWeapon('none');
    this.dancing=true;
    this.danceTime=0;
    g.hud.hint('Dancing   ·   Move to stop',2000);
  }
  nearby() {
    const g=this.game,p=g.player;
    if(p.inVehicle || this.cooldown>0 || !p.alive)return;
    const venue=g.excursions && this.canTravel && g.excursions.nearby(p);
    if(venue)return venue;
    if(distance(p,BAR)<4.1)return {...BAR,key:'bar',label:this.state.together?'Share mango coolers · $20':'Order a mango cooler · $10'};
    if(distance(p,CLUB)<5.6)return {...CLUB,key:'floor',label:this.dancing?'Stop dancing':this.state.together?'Dance with Lia':'Dance'};
    if(distance(p,PIER)<5.1)return {...PIER,key:'pier',label:this.state.together?'Sunset date with Lia':'Watch the sunset'};
    if(this.state.together && distance(p,this.lia.group.position)<2.3)
      return {x:this.lia.group.position.x,z:this.lia.group.position.z,key:'talk',label:'Talk to Lia'};
  }
  interact() {
    const spot=this.nearby();
    if(!spot)return false;
    const g=this.game,withLia=this.state.together;
    if(spot.key==='venue'){g.excursions.start(spot.id);return true;}
    if(spot.key==='floor') {this.toggleDance();return true;}
    this.stopDance();
    if(spot.key==='bar') {
      if(!g.economy.spend(withLia?20:10)){
        g.hud.toast('Not enough cash for drinks','warn',1800);
        return true;
      }
      this.change(8,4,true);
      g.hud.subtitle(withLia?'Lia  ·  Fresh mango and calamansi. Perfect!':'Mango cooler  ·  Happiness +8',3000);
    } else if(spot.key==='pier') {
      g.env.setTime(17.62,true);
      g.cam.yaw=-.72;
      g.cam.pitch=.08;
      g.cam.snap=true;
      this.change(12,8,true);
      g.hud.subtitle(withLia?'Lia  ·  We should come here more often.':'Sunset at the marina  ·  Happiness +12',3500);
    } else {
      this.change(2,1);
      g.hud.subtitle(lines[this.dialog++%lines.length],3400);
    }
    this.cooldown=4;
    return true;
  }
  get canTravel() {
    const g=this.game;
    return !g.excursions?.active && !g.services?.job && !g.mission.active && !g.police.wanted && g.player.alive;
  }
  park() {
    const g=this.game,v=g.player.inVehicle;
    this.stopDance();
    if(v){
      v.place(v.x,v.z,v.yaw);
      g.vehicles.exit();
    }
    g.waypoint=null;
    g.cam.snap=true;
  }
  arrive(place) {
    const g=this.game;
    if(!this.canTravel)return false;
    this.park();
    this.cooldown=0;
    g.player.teleport(place.x,place.z,0);
    g.cam.yaw=0;
    g.cam.pitch=.16;
    if(g.state==='paused')g.resume();
    return true;
  }
  get ownCar() {
    return this.game.economy.vehicles.map(v=>v.live).find(v=>v?.isDrivable && !v.driver);
  }
  returnCar() {
    const car=this.ownCar;
    if(!this.canTravel || !car)return false;
    this.park();
    this.game.vehicles.enter(car);
    this.game.player.followVehicle(0);
    if(this.game.state==='paused')this.game.resume();
    return true;
  }
  driveBus(start=false) {
    if(start && this.game.mission.next?.id !== 'coastliner')return false;
    const g=this.game;
    if(!this.canTravel)return false;
    const {x,z,yaw}=DEPOT;
    const clear=[0,-9,9].find(s=>!g.vehicles.list.some(v=>v!==this.bus && v.active &&
      Math.abs(v.x-x-s)<7 && Math.abs(v.z-z)<2.7));
    if(clear==null)return false;
    this.park();
    if(!this.bus?.isDrivable || !g.vehicles.list.includes(this.bus))
      this.bus=g.vehicles.create('bus',0x26b8b6,'depot');
    this.bus.place(x+clear,z,yaw);
    g.vehicles.enter(this.bus);
    g.player.followVehicle(0);
    g.cam.yaw=yaw;
    if(g.state==='paused')g.resume();
    if(start)return g.mission.start('coastliner');
    return true;
  }
  update(dt) {
    const g=this.game,p=g.player,s=this.state;
    this.cooldown=Math.max(0,this.cooldown-dt);
    if(!p.alive){if(this.lia.group.parent)this.detach();return;}
    if(this.dancing) {
      this.danceTime+=dt;
      if(this.danceTime>=6) {
        const club=distance(p,CLUB)<6;
        this.danceTime=0;
        this.change(club?6:2,club?4:1);
        g.hud.toast(club?'Great rhythm  ·  Happiness +6':'Happiness +2','good',1400);
      }
    } else s.happiness=Math.max(0,s.happiness-dt/120);
    const beat=Math.floor(g.time*4);
    if(this.beat!==beat) {
      this.beat=beat;
      if(beat%4===0)this.refresh();
      if(!p.inVehicle)g.audio.clubBeat(beat,clamp(1-distance(p,CLUB)/26,0,1));
    }
    if(s.together)this.follow(dt);
  }
  follow(dt) {
    const g=this.game,p=g.player,v=p.inVehicle,model=this.lia,group=model.group;
    group.visible=v?.typeId!=='motorcycle';
    if(v) {
      if(group.parent!==v.tilt) {
        v.tilt.add(group);
        const [x,y,z]=v.type.seat || [0.36,v.typeId==='sports'?-.32:-.1,-.06];
        group.position.set(-x,y,v.typeId==='bus' ? .9 : z);
        group.rotation.set(0,0,0);
      }
      model.update(dt,{drive:true});
      return;
    }
    const changed=group.parent!==g.scene;
    if(changed)g.scene.add(group);
    const pos=group.position;
    const side=this.dancing?1.48:1.14, back=this.dancing?0:.78;
    let x=p.x+side*Math.cos(p.yaw)-back*Math.sin(p.yaw);
    let z=p.z-side*Math.sin(p.yaw)-back*Math.cos(p.yaw);
    if(g.layout.insideBuilding(x,z,.32)) {
      x=p.x-side*Math.cos(p.yaw);
      z=p.z+side*Math.sin(p.yaw);
    }
    const d=Math.hypot(x-pos.x,z-pos.z);
    const snap=changed || d>12;
    const t=snap?1:Math.min(1,dt*4.8);
    const u=pos.x+(x-pos.x)*t,w=pos.z+(z-pos.z)*t;
    if(!g.layout.insideBuilding(u,w,.3))pos.set(u,g.layout.characterY(u,w),w);
    else pos.set(x,g.layout.characterY(x,z),z);
    const moving=!snap && d>.19;
    const yaw=moving?Math.atan2(x-pos.x,z-pos.z):Math.atan2(p.x-pos.x,p.z-pos.z);
    group.rotation.y=snap?yaw:dampAngle(group.rotation.y,yaw,8,dt);
    model.update(dt,{speed:moving?d*4:0,dance:this.dancing?2:0,swim:pos.y<=-SWIM_DEPTH});
  }
}
