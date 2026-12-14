import { CharacterModel } from '../player/CharacterModel.js';
import { Vehicle } from '../vehicles/Vehicle.js';
import { PARKWAY } from '../world/CoastRoad.js';
import { RUNWAY } from '../world/CityLayout.js';
import { clamp } from '../utils/math.js';

const distance = (a,b) => Math.hypot(b.x-a.x,b.z-a.z);
const heading = (a,b) => Math.atan2(b.x-a.x,b.z-a.z);
const turn = angle => Math.atan2(Math.sin(angle),Math.cos(angle));

function event(id,name,icon,route,limit,difficulty,reward,pace,brief) {
  const start={...route[0],yaw:heading(route[0],route[1])};
  // Sample gates along the route, but steer rivals on the full-resolution line.
  const points=route.filter((_,i)=>i && (i%4===0 || i===route.length-1));
  if (points.length>1 && distance(points.at(-1),points.at(-2))<20) points.splice(-2,1);
  return { id,name,icon,start,points,limit,difficulty,reward,pace,brief,route,
    type:'race',rivals:true,travel:true,needsVehicle:true,radius:9 };
}
export function raceEvents() {
  const summit = PARKWAY.findIndex(p=>p.x===237);
  return [
    event('strip','Pacific Sprint','1',Array.from({length:25},(_,i)=>({x:-23+i*18.5,z:RUNWAY.z})),
      32,1,950,48,'Beat two rivals down the runway. Hold the accelerator as the countdown ends.'),
    event('switchbacks','Solara Switchbacks','2',PARKWAY.slice(4,summit+1),
      118,2,1900,26,'Head west into the trees. Brake before the bends and follow the blue gates to the ridge.'),
    event('ridge','Crown to Coast','3',PARKWAY.slice(summit),
      105,3,2300,32,'Race from the northern ridge to Port Cobre. Carry speed through the long sweeping turns.'),
  ];
}

// Non-contact racers stay outside traffic and Rapier integration. The same
// centerline distance is used for the timing gates, standings and finish line.
export class RaceGrid {
  constructor(game,def) {
    this.game=game;
    this.path=def.route;
    this.def=def;
    this.metres=[0];
    for(let i=1;i<this.path.length;i++) this.metres.push(this.metres.at(-1)+distance(this.path[i-1],this.path[i]));
    this.gates=[0,...def.points.map(p=>this.metres[this.path.indexOf(p)])];
    this.cars=[['spider',0xf7454b,-3.4],['volta',0xffba29,3.4]].map(([type,color,lane],i)=>{
      const car=new Vehicle(game,type,color,'rival');
      car.body.setEnabled(false);
      car.driver='rival';
      car.place(def.start.x,def.start.z,def.start.yaw);
      const driver=new CharacterModel(game.assets,game.economy.previewDriver(i?'kai':'mira'));
      car.tilt.add(driver.group);
      driver.group.position.set(...car.type.seat);
      driver.update(.3,{drive:true});
      return {car,driver,lane,s:0,pace:def.pace*(1-i*.09),accel:(def.id==='strip'?9:6)-i,finished:false};
    });
    this.position=1;
    this.update(0,0);
  }

  at(s) {
    const n=this.metres;
    let lo=0,hi=n.length-1;
    while(hi>lo+1) {
      const mid=(lo+hi)>>1;
      if(n[mid]>s)hi=mid;
      else lo=mid;
    }
    const a=this.path[lo],b=this.path[hi],t=clamp((s-n[lo])/(n[hi]-n[lo]),0,1);
    return { x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t };
  }

  update(dt,gate) {
    const end=this.metres.at(-1), p=this.game.player;
    const target=this.def.points[gate];
    const progress=clamp(this.gates[gate+1]-distance(p,target),this.gates[gate],this.gates[gate+1]);
    this.position=1;
    for(const r of this.cars) {
      const car=r.car;
      const curve=Math.abs(turn(heading(this.at(r.s+17),this.at(r.s+37))-heading(this.at(r.s),this.at(r.s+17))));
      const speed=r.finished?0:r.pace/(1+curve*.92);
      car.speed+=clamp(speed-car.speed,-dt*12,dt*r.accel);
      r.s=Math.min(end,r.s+dt*car.speed);
      const a=this.at(r.s);
      car.yaw=heading(this.at(Math.max(0,r.s-5)),this.at(Math.min(end,r.s+5)));
      car.x=a.x+r.lane*Math.cos(car.yaw);
      car.z=a.z-r.lane*Math.sin(car.yaw);
      car.controls.steer=turn(heading(a,this.at(r.s+9))-car.yaw);
      car.controls.brake=car.speed>speed?1:0;
      car.braking=!!car.controls.brake || dt===0;
      car.update(dt,this.game.camera.position);
      if(r.s>=end-this.def.radius) r.finished=true;
      if(r.finished || r.s>progress) this.position++;
    }
  }
  blips() {
    return this.cars.map(({car},i)=>({x:car.x,z:car.z,color:i?'#ffbb39':'#ff544b',label:'Rival',small:true}));
  }
  dispose() {
    for(const r of this.cars) { r.driver.dispose(); r.car.dispose(); }
    this.cars.length=0;
  }
}
