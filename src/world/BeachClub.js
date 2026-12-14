import * as THREE from 'three';
import { CharacterModel, NPC_VARIANTS, SKIN_TONES } from '../player/CharacterModel.js';
import { GeoBuilder } from '../utils/GeoBuilder.js';

export const CLUB = {x:-355,z:243};
export const BAR = {x:-365,z:244};
export const PIER = {x:118,z:279};


export class BeachClub {
  constructor(city,{W,D,col,signs}) {
    const bulbs=new GeoBuilder(), {x,z}=CLUB;
    W.flat(-371,235,-346,253,0.052,0xffffff,1/3);
    const solid=(x,z,w,h,d,color)=>{
      D.box(x,0.05,z,w,h,d,color);
      col(x,h/2,z,w/2,h/2,d/2);
    };
    const sign=(text,x,y,z,w,h,fg)=> signs.push({text,x,y,z,w,h,yaw:Math.PI,bg:'#201331',fg,accent:'#f85d83'});
    // Slatted teak roof, bottle shelves, stone counter and brass foot rail.
    const bx=BAR.x;
    solid(bx,245,8,1.04,0.86,0x723932);
    D.box(bx,1.09,245,8.3,0.11,1.04,0xe8cab1);
    bulbs.box(bx,0.94,244.55,7.9,0.055,0.04,0xffbb48);
    solid(bx,249,8,2.8,0.42,0x462438);
    for(const dx of [-4,4])for(const dz of [243,249])solid(bx+dx,dz,.21,3.53,.21,0x483030);
    for(let i=0;i<15;i++)D.box(bx,3.43,242.2+i*.52,9,.2,.36,0x773e2c);
    for(let j=0;j<3;j++) {
      const y=.87+j*.61;
      bulbs.box(bx,y,248.57,7,.05,.5,0xff9964);
      for(let i=0;i<18;i++) {
        const u=bx-3.12+i*.365;
        const color=[0x209284,0x64c8bb,0xca643b,0x9c3160,0xffd575][(i+j*2)%5];
        D.cyl(u,y+.06,248.57,.11,.085,.27,7,color);
        D.cyl(u,y+.33,248.57,.048,.039,.115,7,color);
      }
    }
    sign('JUICE  BAR',bx,3.43,241.98,5,.93,'#ffdda2');
    for(const dx of [-3,-1.8,1.8,3]) {
      D.cyl(bx+dx,.06,243.6,.1,.07,.62,9,0xbb8050);
      D.cyl(bx+dx,.68,243.6,.31,.31,.12,12,0x94294b);
    }
    // DJ console, stacks, open sea behind the floor.
    solid(x,249,4.5,1.02,1.1,0x161927);
    for(let i=-9;i<=9;i++)bulbs.box(x+i*.212,.19,248.43,.115,.46+.26*Math.cos(i*1.45),.04,0x68f4de);
    for(const side of [-1,1]) {
      const u=x+side*5.1;
      solid(u,249,1.15,2.36,1.1,0x212331);
      for(const level of [0.65,1.7]) {
        D.box(u,level-.42,248.42,.85,.84,.09,0x11131f);
        bulbs.box(u,level-.26,248.36,.54,.52,.04,0x96287b);
      }
      for(const t of [237,251])solid(u,t,.19,4.46,.19,0x30243c);
      for(let i=0;i<18;i++){
        const h=4.45-.63*Math.sin(Math.PI*i/17);
        bulbs.cyl(u,h,237+14*i/17,.062,.087,.135,6,0xffcd73);
      }
    }
    D.box(x,4.27,251,10.4,.2,.28,0x30243c);
    sign('HAPPINESS',x,3.84,250.72,9.45,1.7,'#ffb6d4');
    city._mesh(bulbs,city.assets.mat.basic,'club-lights',{});
    this.tiles=[];
    for(let k=0;k<4;k++){
      const builder=new GeoBuilder();
      for(let j=0;j<9;j++)for(let i=0;i<9;i++){
        if(Math.max(Math.abs(i-4),Math.abs(j-4))%4!==k)continue;
        builder.flat(x-4.46+i,z-4.46+j,x-3.54+i,z-3.54+j,.073,0xffffff);
      }
      const mat=new THREE.MeshBasicMaterial();
      city._mesh(builder,mat,'club-tiles',{});
      this.tiles.push(mat);
    }
    this.crowd=new THREE.Group();
    city.root.add(this.crowd);
    const patrons=[[-3.4,-3.2,.56],[3,-3,-.55],[-3.1,-.45,1.75],[3,0,-1.7],
      [-2.4,2.5,1.8],[2.8,2.85,-1.95],[-.3,3.6,2.9],[0,7.1,Math.PI],[-10,3.24,Math.PI],[-12.9,-2.1,.48],[-12,-1.2,-2.7]];
    this.people=patrons.map(([dx,dz,yaw],i)=>{
      const person=new CharacterModel(city.assets,{...NPC_VARIANTS[[4,2,0,4,1,0,2,5,1,4,0][i]],
        skin:SKIN_TONES[i%5],shirt:[0xff5761,0x41c9e0,0xe5ce4d,0x952f65,0x293076,0xf8efe0][i%6],
        pants:[0x252534,0xb46852,0xe2dec4,0x294d73][i%4],backpack:false});
      person.group.position.set(x+dx,.073,z+dz);
      person.group.rotation.y=yaw;
      this.crowd.add(person.group);
      return person;
    });
  }
  update(dt,cam,time) {
    const d=Math.hypot(cam.x-CLUB.x,cam.z-CLUB.z);
    this.crowd.visible=d<88;
    const beat=Math.floor(time*2);
    if(this.beat!==beat) {
      this.beat=beat;
      this.tiles.forEach((m,i)=>m.color.setHex([0x163a5c,0xa42f72,0x55337f,0x208686][(beat+i)%4]));
    }
    if(d>=88)return;
    this.people.forEach((actor,i)=>actor.update(dt,{dance:i<7 ? 1+i%2 : 0,lod:d>32?1:0,lookYaw:.33*Math.sin(time+i)}));
  }
}
