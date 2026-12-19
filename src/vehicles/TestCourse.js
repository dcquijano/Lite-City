import { clamp } from '../utils/math.js';

// A height field sampled at four tire patches. Keep the prototype completely
// separate from the flat Rapier city world. Units are metres and seconds.
export const deck=[
  [-10,0],[32,0],[55,5],[70,5],[92,0],[104,0],[111,1.4],
  [111,0],[137,0],[155,3],[202,3],[220,0],[255,0]
];
export function courseHeight(x,z){
  if(z>=11&&z<28&&x>.45)return .22;
  for(let i=1;i<deck.length;i++){
    const [a,y]=deck[i-1],[b,h]=deck[i];
    if(z<b)return y+(h-y)*(z-a)/(b-a);
  }
  return 0;
}

const tires=[[.84,1.42],[-.84,1.42],[.84,-1.4],[-.84,-1.4]];
export class TestCourse {
  constructor(vertical=true){
    this.vertical=vertical;
    this.reset();
  }
  reset(){
    Object.assign(this,{x:0,z:0,y:0,v:0,yaw:0,pitch:0,roll:0,vy:0,vp:0,vr:0,
      contacts:4,accumulator:0,offsets:[0,0,0,0],landing:0});
  }
  advance(dt,gas,steer,brake){
    this.accumulator+=Math.min(.1,dt);
    const h=1/120;
    while(this.accumulator+1e-10>=h){
      this.accumulator-=h;
      this.tick(h,gas,steer,brake);
    }
  }
  tick(h,gas,steer,brake){
    const grip=this.contacts/4;
    const force=gas*(gas*this.v<0?14:8)+9.81*Math.sin(this.pitch);
    this.v=clamp(this.v+(force*grip-this.v*.14)*h,-9,29);
    const drag=(brake?24:!gas?1.7:.4)*grip*h;
    this.v=Math.sign(this.v)*Math.max(0,Math.abs(this.v)-drag);
    this.yaw=clamp(this.yaw+steer*clamp(this.v/6,-1,1)*grip*h,-.72,.72);
    this.x+=Math.sin(this.yaw)*this.v*h;
    this.z+=Math.cos(this.yaw)*this.v*h;
    if(Math.abs(this.x)>6||this.z>249||this.z< -5){
      this.x=clamp(this.x,-6,6);this.z=clamp(this.z,-5,249);
      this.v=0;this.yaw=0;
    }
    if(!this.vertical){this.y=courseHeight(this.x,this.z);return}
    const s=Math.sin(this.yaw),c=Math.cos(this.yaw);
    let a=-9.81,ap=0,ar=0,contacts=0,floor=-Infinity;
    for(let i=0;i<4;i++){
      const [x,z]=tires[i];
      const height=courseHeight(this.x+c*x+s*z,this.z+c*z-s*x);
      const rest=height+z*this.pitch-x*this.roll;
      const compression=rest-this.y;
      this.offsets[i]=clamp(compression,-.16,.16);
      floor=Math.max(floor,rest-.155);
      if(compression<-.12)continue;
      const velocity=this.vy-z*this.vp+x*this.vr;
      const normal=clamp(9.81/4+compression*60-velocity*4.4,0,35);
      if(normal>0)contacts++;
      a+=normal;ap-=z*normal/1.86;ar+=x*normal/.89;
    }
    if(!this.contacts&&contacts)this.landing=-this.vy;
    this.contacts=contacts;
    this.vy+=a*h;
    this.y+=this.vy*h;
    if(this.y<floor){this.y=floor;this.vy=Math.max(0,this.vy)}
    this.vp+=(ap-this.vp*2)*h;this.vr+=(ar-this.vr*2)*h;
    this.pitch=clamp(this.pitch+this.vp*h,-.39,.39);
    this.roll=clamp(this.roll+this.vr*h,-.29,.29);
    if(!Number.isFinite(this.y)||this.y< -1)this.reset();
  }
}
