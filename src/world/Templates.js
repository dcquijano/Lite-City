import * as THREE from 'three';
import { inBounds } from './CityLayout.js';
import { villageStreet } from './Village.js';

// Each part is [local x,y,z, width,height,depth, optional colour].
const dark=0x233e4b,glass=0x428b99,cream=0xffedcb;
const facade=(h)=>[[0,h/2,0,10,h,7],[0,h,0,10.8,.45,7.8,dark],
  [0,1.3,3.54,1.7,2.6,.15,dark],...Array.from({length:h>5?6:2},(_,i)=>
    [i%2?3:-3,1.9+3*Math.floor(i/2),3.55,2.45,1.55,.18,glass])];
export const templates={
  stop:{size:[4,2.8,1.7],cue:'click',parts:[[0,2.74,0,4,.23,1.7],[0,1.4,-.71,3.8,2.6,.12,glass],
    ...[-1.8,1.8].map(x=>[x,1.34,.55,.13,2.7,.13,dark]),[0,.52,-.15,3,.22,.63,cream]]},
  shop:{size:[10,4.6,7],cue:'cash',parts:[...facade(4.6),[0,3.35,4,9.6,.28,1.4,0xe56645]]},
  apartment:{size:[10,10,7],cue:'click',parts:facade(10)},
  incident:{size:[3,1.2,1],cue:'checkpoint',parts:[[0,.96,0,3,.55,.24,0xff8237],
    ...[-1,0,1].map(x=>[x,.96,0,.36,.56,.25,cream]),...[-1,1].map(x=>[x,.38,0,.14,.8,.5,dark])]},
  sign:{size:[1.6,2.2,.3],cue:'click',parts:[[0,1,0,.12,2,.12,dark],[0,2,0,1.6,.52,.14]]},
  bench:{size:[2.4,1,.8],cue:'click',parts:[[0,.49,0,2.4,.13,.8],[0,.81,-.34,2.4,.6,.12],
    ...[-1,1].map(x=>[x,.24,0,.14,.5,.62,dark])]},
  beacon:{size:[5,15,5],cue:'checkpoint',parts:[[0,5,0,4,10,4,dark],[0,10,0,6,.7,6],
    [0,12,0,3.9,3.5,3.9,0xffce53],[0,14,0,5,.62,5,dark],[0,15,0,.45,2,.45,cream],
    ...[-1.9,1.9].flatMap(x=>[-1.9,1.9].map(z=>[x,12,z,.32,4,.32,dark]))]}
};

export function bounds(item){
  const [w,h,d]=templates[item.type].size;
  return {x:item.x,z:item.z,h,w:item.turn%2?d:w,d:item.turn%2?w:d};
}
export function validatePatch(items,layout){
  if(!Array.isArray(items)||items.length>256)return ['Expected up to 256 objects'];
  const occupied=[],errors=[],ids=new Set();
  for(const p of items){
    if(!p||typeof p.id!=='string'||!/^[\w-]{1,60}$/.test(p.id)||ids.has(p.id)||
      !Object.hasOwn(templates,p.type)||typeof p.label!=='string'||p.label.length>60||
      ![0,1,2,3].includes(p.turn)||![p.x,p.z].every(Number.isFinite)||!inBounds(p.x,p.z,2)||
      (p.tint!=null&&(!Number.isInteger(p.tint)||p.tint<0||p.tint>0xffffff))){
      errors.push('Invalid template, coordinates or duplicate ID: '+p?.id);continue;
    }
    ids.add(p.id);
    const b=bounds(p);
    if(occupied.some(o=>Math.abs(b.x-o.x)<(b.w+o.w)/2&&Math.abs(b.z-o.z)<(b.d+o.d)/2))errors.push(p.id+' overlaps another object');
    occupied.push(b);
    for(const dx of [-b.w/2,0,b.w/2]){
      if([-b.d/2,0,b.d/2].some(dz=>{
        const x=b.x+dx,z=b.z+dz;
        return villageStreet(x,z)||layout.surfaceAt(x,z)==='asphalt'||layout.insideBuilding(x,z,0)||layout.inWater(x,z);
      })){errors.push(p.id+' overlaps a road, building or water');break}
    }
  }
  return errors;
}

export class DistrictObjects {
  constructor(game){this.g=game;this.instances=[]}
  clear(){
    for(const item of this.instances){
      item.root.removeFromParent();
      this.g.physics.removeStaticBox(item.collider);
      item.tag.material.map.dispose();
      item.tag.material.dispose();
    }
    this.instances.length=0;
  }
  load(patch){
    const errors=validatePatch(patch,this.g.layout);
    if(errors.length)return errors;
    this.clear();
    for(const p of patch)this.place(p);
    return [];
  }
  place(p){
    const g=this.g,def=templates[p.type],root=new THREE.Group();
    const [w,h,d]=def.size,y=g.layout.groundY(p.x,p.z),a=p.turn*Math.PI/2;
    root.name=p.id;
    root.rotation.y=a;
    root.position.set(p.x,y,p.z);
    for(const [x,y,z,w,h,d,color] of def.parts)g.excursions.box(root,x,y,z,w,h,d,color??p.tint??0x99ccbb);
    const canvas=document.createElement('canvas');
    canvas.width=512;canvas.height=84;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#102938';ctx.fillRect(0,0,512,84);
    ctx.fillStyle='#ffe9a5';ctx.font='bold 39px system-ui';ctx.textAlign='center';
    ctx.fillText(p.label,256,55,490);
    const map=new THREE.CanvasTexture(canvas);
    map.colorSpace=THREE.SRGBColorSpace;
    const tag=new THREE.Sprite(new THREE.SpriteMaterial({map}));
    tag.position.set(0,h+.62,0);
    tag.scale.set(4.3,.71,1);
    root.add(tag);
    g.scene.add(root);
    const collider=g.physics.addStaticBoxR(p.x,(h+y)/2,p.z,w/2,(h+y)/2,d/2,a);
    this.instances.push({id:p.id,label:p.label,x:p.x+Math.sin(a)*(d/2+1.3),z:p.z+Math.cos(a)*(d/2+1.3),
      root,tag,collider,cue:def.cue});
  }
  update(p){
    for(const o of this.instances){
      const d2=(p.x-o.x)**2+(p.z-o.z)**2;
      o.root.visible=d2<340**2;
      o.tag.visible=d2<40**2;
    }
  }
}
