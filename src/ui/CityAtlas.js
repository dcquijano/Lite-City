import { GRID, RUNWAY, lineC } from '../world/CityLayout.js';
import { WATERWAYS } from '../world/Waterways.js';
import { villageRoads } from '../world/Village.js';
import { shoreAt, BYWAYS } from '../world/CoastRoad.js';
import { makeRng } from '../utils/math.js';

// Render the static survey once. Both HUD and pause map sample this same canvas.
export const HALF_W = 1480, HALF_H = 900;
export const LAND = '#304f43';
const roof = ['#899497','#829499','#9ba39d','#91a0a2','#92a1a9'];
const grove = ['#40614b','#53775a','#59785d','#3a5e50','#486e53','#33594a'];
const lots = {
  heights:'#465760', aviation:'#586869', residential:'#4a6457', downtown:'#52616c',
  industrial:'#645e58', solara:'#77695e', port:'#625c55', harbor:'#4f6368'
};

export function drawAtlas(canvas,layout) {
  const c=canvas.getContext('2d'), rng=makeRng(7119), scale=1.25;
  canvas.width=HALF_W*2*scale;
  canvas.height=HALF_H*2*scale;
  c.setTransform(scale,0,0,scale,HALF_W*scale,HALF_H*scale);
  c.lineJoin='round';
  c.lineCap='round';
  const rect=(x,z,w,d,color)=>{
    c.fillStyle=color;
    c.fillRect(x,z,w,d);
  };
  function disk(x,z,r,color) {
    c.beginPath(); c.arc(x,z,r,0,Math.PI*2); c.fillStyle=color; c.fill();
  }
  function line(path,width,color) {
    c.beginPath();
    for (const p of path) c.lineTo(p.x,p.z);
    c.lineWidth=width;
    c.strokeStyle=color;
    c.stroke();
  }
  function tree(x,z,r) {
    disk(x+1.3,z+2.3,r*1.1,'#182f3496');
    disk(x,z,r,rng.pick(grove));
    disk(x-r*.2,z-r*.22,r*.66,'#adcd8134');
  }

  rect(-HALF_W,-HALF_H,HALF_W*2,HALF_H*2,LAND);
  // Layered relief outside the urban core, with ridgelines and groves.
  for (let i=0;i<92;i++) {
    const x=rng.range(-HALF_W,HALF_W), z=rng.range(-920,180);
    const radius=rng.range(45,220), phase=rng()*6.28;
    for (let j=8;j>0;j--) {
      c.beginPath();
      for (let k=0;k<80;k++) {
        const a=k*Math.PI/40;
        const r=radius*(j/10+.028*Math.sin(a*7+phase)+.13*Math.cos(a*3+phase));
        c.lineTo(x+Math.cos(a)*r,z+Math.sin(a)*r*.76);
      }
      c.closePath();
      c.fillStyle=i%3===0?'#1e353a17':'#8999530e';
      c.fill();
      c.lineWidth=.85; c.strokeStyle='#a2bb861f'; c.stroke();
    }
  }
  for(let i=0;i<540;i++) {
    const x=rng.range(-1320,1320),z=rng.range(-840,190);
    if(Math.abs(x)<400 && z>-480) continue;
    for(let j=0;j<24;j++) tree(x+rng.range(-29,29),z+rng.range(-23,23),rng.range(2,8));
  }

  const coast=[];
  for(let x=-HALF_W;x<=HALF_W;x+=5) coast.push({x,z:shoreAt(x)});
  rect(-HALF_W,217,HALF_W*2,800,'#d8ba84');
  const sea=c.createLinearGradient(0,241,0,525);
  for(const [n,col] of [[0,'#68bcba'],[.22,'#2a888c'],[.47,'#176175'],[1,'#102f4a']]) sea.addColorStop(n,col);
  c.beginPath(); c.moveTo(-HALF_W,HALF_H);
  for(const p of coast)c.lineTo(p.x,p.z);
  c.lineTo(HALF_W,HALF_H);
  c.fillStyle=sea; c.fill();
  for(let i=1;i<=9;i++) {
    line(coast.map(({x,z})=>({x,z:z+i*i*3.4+i*3*Math.sin(x*.014+i*.3)})),1.4,'#c5ffed29');
  }
  line(coast,4,'#e6f0cb');
  for(let i=0;i<2900;i++){
    const x=rng.range(-HALF_W,HALF_W);
    rect(x,shoreAt(x)+rng.range(4,350),rng.range(2,14),1,'#c2f4eb38');
  }
  for (const banks of WATERWAYS) {
    for(const [border,fill] of [[4,'#9fa97d'],[2,'#73afa0'],[0,'#2c8190'],[-5,'#22677b']]) {
      const river=banks.filter(q=>q.z<=shoreAt((q.left+q.right)/2)+2 && q.right-q.left>-2*border);
      c.beginPath();
      for(const q of river)c.lineTo(q.left-border,q.z);
      for(const q of river.reverse())c.lineTo(q.right+border,q.z);
      c.closePath();c.fillStyle=fill;c.fill();
    }
  }
  rect(-700,217,1400,7,'#bfa076');
  for(const p of [layout.beach.pier,layout.beach.marinaPier]) if(p) {
    rect(p.x-p.w/2+3,p.z0,p.w,p.z1-p.z0+3,'#23314095');
    rect(p.x-p.w/2,p.z0,p.w,p.z1-p.z0,'#f2dbaf');
  }
  rect(225,217,195,51,'#819194');
  for(const x of [275,355]) {
    rect(x-8,228,16,36,'#414c5a');
    rect(x-2,230,4,57,'#e7ae57');
  }
  rect(-276,224,26,37,'#977969');
  disk(-265,245,12,'#e7cfb5');
  disk(-265,245,9,'#777c80');
  rect(-371,235,25,18,'#d38a87');
  rect(187,248,10,38,'#d5c599');

  // Real building footprints, height-dependent shadows and rooftop details.
  for(const b of layout.blocks) {
    const {x0,z0,w,d,cx,cz}=b;
    const isPark=b.type==='park';
    rect(x0-5,z0-5,w+10,d+10,'#687775');
    rect(x0,z0,w,d,isPark?'#638453':lots[b.district]||'#53636c');
    if(isPark) {
      rect(cx-2,z0,4,d,'#c9c7a0');
      rect(x0,cz-2,w,4,'#c9c7a0');
      if(b===layout.specials.park)disk(cx+13,cz-11,8,'#4d9eb3');
    } else {
      for(let j=0;j<4;j++) rect(x0+5+j*3,z0+4,1,6,'#afaf9c8c');
    }
    for(const bd of b.buildings) {
      const x=bd.x-bd.w/2,z=bd.z-bd.d/2, s=Math.min(11,1.5+bd.h*.1);
      rect(x+s*.72,z+s,bd.w,bd.d,'#1a2d3e9f');
      rect(x,z,bd.w,bd.d,bd.kind==='container'?rng.pick(['#ba845b','#89b4ac','#a4a39e']):rng.pick(roof));
      rect(x,z,bd.w,1.4,'#e4e4cd94');
      rect(x,z,1.2,bd.d,'#dcdcc987');
      if(bd.d>=9 && bd.w>=9) {
        rect(x+3,z+3,bd.w-6,bd.d-6,'#29334a32');
        if(bd.gable) rect(x+bd.w/2,z+1,bd.w/2-1,bd.d-2,'#41414d68');
        else {
          const u=x+rng.range(2,bd.w*.55),v=z+rng.range(2,bd.d*.5);
          rect(u+1,v+2,5,4,'#4c5a63');rect(u,v,5,4,'#c0c2b8');
          if(bd.w>29) for(let j=0;j<3;j++)rect(x+3,z+5+j*4,7,2,'#657985');
        }
      }
    }
  }
  for(const t of layout.trees)tree(t.x,t.z,t.s*(t.palm?2.1:3.2));
  const {x0,x1,z,links}=RUNWAY;
  rect(x0-6,z-17,x1-x0+12,40,'#556665');
  rect(x0,z-13,x1-x0,26,'#9da9a7');
  rect(x0+1,z-12,x1-x0-2,24,'#495964');
  for(let x=x0+22;x<x1-22;x+=18)rect(x,z-1,9,2,'#f1f0dc');
  for(const x of [x0+3,x1-15]) for(let k=-4;k<=4;k++) rect(x,z+k*2,12,1,'#f7f6e7');
  rect(-330,325,100,92,'#7e9d73');
  rect(-230,327,12,8,'#caad84');
  rect(-490,-559,220,26,'#485765');
  const roads=villageRoads.map(points=>({points,main:false}));
  const street=(x,z,u,v,main)=>roads.push({points:[{x,z},{x:u,z:v}],main});
  for(let i=GRID.west;i<=GRID.east;i++) street(lineC(i),-490,lineC(i),210,i===6||i===0);
  for(let j=GRID.north;j<=GRID.south;j++) street(-420,lineC(j),420,lineC(j),j===6||j===1);
  for(const x of links)street(x,z+13,x,-490,false);
  BYWAYS.forEach((points,i)=>roads.push({points,main:i===0}));
  for(const {points,main} of roads)line(points,main?14:9,'#374955');
  for(const {points,main} of roads)if(!main)line(points,6.7,'#c3ceca');
  for(const {points,main} of roads)if(main)line(points,11,'#ffe2a0');
  for(const {points,main} of roads)if(main)line(points,2,'#c48844');
  // Fade unexplorable hinterland outwards.
  const vignette=c.createRadialGradient(0,-170,520,0,-170,1130);
  vignette.addColorStop(0,'#0d1b2c00');vignette.addColorStop(1,'#101f30cb');
  rect(-HALF_W,-HALF_H,HALF_W*2,HALF_H*2,vignette);
}
