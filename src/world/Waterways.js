import * as THREE from 'three';
import { onByway, shoreAt } from './CoastRoad.js';

// Metres below the waterline. Feet stop following the bed at shoulder depth.
export const SWIM_DEPTH = 1.3;

export const DIVE_SITES = [
  { id:'reef', name:'Prism Reef', x:-185, z:375, color:'#51ecda', icon:'↓', onFoot:true },
  { id:'ruins', name:'Sunken Court', x:235, z:405, color:'#51ecda', icon:'↓', onFoot:true },
];

// Cross sections in world metres. The river widens into a tidal inlet.
// Bounded side lagoons taper to a point at each end.
function channel(z0,z1,solve) {
  const banks=[];
  for(let z=z0;z<=z1;z+=3) {
    const [x,w]=solve(z);
    banks.push({z,left:x-w,right:x+w});
  }
  return banks;
}
export const WATERWAYS=[
  channel(-468,303,z=>[
    -501+21*Math.sin(z*.033)+8*Math.sin(z*.069),
    Math.min(1,Math.sqrt((z+468)/56))*(14+3*Math.sin(z*.062)+.15*Math.max(0,z-150)),
  ]),
  channel(-102,135,z=>{
    const t=(z+102)/237;
    return [518-21*Math.sin(z*.034)+9*Math.cos(z*.072),
      Math.sqrt(t*(1-t))*(96+25*Math.cos(z*.042))+4*Math.sin(Math.PI*t*10)];
  }),
  channel(-309,-165,z=>{
    const t=(z+309)/144;
    return [514+13*Math.sin(z*.049),Math.sqrt(t*(1-t))*(84+26*Math.cos(z*.069))];
  }),
];

// Signed distance along the cross section to the nearest bank.
function bankDistance(x,z) {
  if (Math.abs(x)<430 || Math.abs(x)>610) return -Infinity;
  for(const banks of WATERWAYS) {
    const f=(z-banks[0].z)/3, i=Math.floor(f);
    if(i<0 || i>=banks.length-1)continue;
    const a=banks[i],b=banks[i+1];
    const left=a.left+(b.left-a.left)*(f-i), right=a.right+(b.right-a.right)*(f-i);
    if (x*left>0) return Math.min(x-left,right-x);
  }
  return -Infinity;
}

export function insideChannel(x,z,extra=0) {
  return bankDistance(x,z)>=-extra;
}

// A gently shelving beach drops away offshore. At the tidal inlet use the
// deeper of the two beds so there is no sandbar across the river mouth.
export function bedDepth(x,z) {
  const bank=Math.max(0,bankDistance(x,z));
  const offshore=z>224 ? Math.max(0,z-shoreAt(x)) : 0;
  return Math.max(Math.min(9,bank*.55),Math.min(34,offshore*.2+Math.max(0,offshore-10)*.36));
}

// Cut the three basins into the greenbelt. The same triangles supply visible
// terrain and collision, including the sloping bed beneath transparent water.
export function buildTerrain(grass,sand,wet) {
  const quad=(mesh,a,b,c,d,scale)=>mesh.quad(a,b,c,d,0xffffff,
    [a[0]/scale,a[2]/scale,b[0]/scale,b[2]/scale,c[0]/scale,c[2]/scale,d[0]/scale,d[2]/scale]);
  grass.flat(-430,-740,430,217,0,0xffffff,1/12);
  for (const side of [-1,1]) {
    const x0=side<0 ? -740 : 430, x1=side<0 ? -430 : 740;
    let start=-740;
    const channels=WATERWAYS.filter(banks=>side*banks[0].left>0).sort((a,b)=>a[0].z-b[0].z);
    for (const banks of channels) {
      grass.flat(x0,start,x1,banks[0].z,0,0xffffff,1/12);
      let previous;
      for (let i=0;i<banks.length;i++) {
        const z=Math.min(217,banks[i].z);
        const {left,right}=banks[i];
        const row=[[x0,0,z]];
        for (let j=0;j<=8;j++) {
          const x=left+(right-left)*j/8;
          row.push([x,-bedDepth(x,z),z]);
        }
        row.push([x1,0,z]);
        if (previous) for(let j=1;j<row.length;j++) {
          const mesh=j===1 || j===row.length-1 ? grass : wet;
          quad(mesh,row[j-1],row[j],previous[j],previous[j-1],12);
        }
        previous=row;
        start=z;
        if(z===217)break;
      }
    }
    if(start<217)grass.flat(x0,start,x1,217,0,0xffffff,1/12);
  }

  // Closely spaced profiles at the inlet follow both the river and coast.
  const point=(x,z)=>[x,.02-bedDepth(x,z),z];
  for(let x=-740;x<740;) {
    const inlet=x>=-560 && x<-440, next=x+(inlet?2:10);
    const a=shoreAt(x), b=shoreAt(next);
    let l=point(x,217), r=point(next,217);
    function band(mesh,z0,z1) {
      const u=point(x,z0),v=point(next,z1);
      quad(mesh,u,v,r,l,9);
      l=u; r=v;
    }
    const rows=inlet ? 20 : 1;
    for(let j=1;j<=rows;j++)band(sand,217+(a-222.5)*j/rows,217+(b-222.5)*j/rows);
    for(const d of [0,3,6,10,18,36,68,680])band(wet,a+d,b+d);
    x=next;
  }
}

// A shallow wave under bridge decks keeps their dry surfaces visible.
export function channelGeometry() {
  const pos=[],uv=[],depth=[],indices=[];
  for(const banks of WATERWAYS) {
    for(let i=0;i<banks.length;i++) {
      const {left,right,z}=banks[i];
      for(let j=0;j<=8;j++) {
        const x=left+(right-left)*j/8,bridge=onByway(x,z,15);
        const y=bridge ? .021 : z>217 ? .066 : .053;
        const n=depth.length;
        pos.push(x,y,z);
        uv.push(x/24,-z/24);
        depth.push(bedDepth(x,z));
        if(i && j && z<shoreAt(x)+4)indices.push(n-10,n-1,n,n-10,n,n-9);
      }
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setAttribute('coastDepth',new THREE.Float32BufferAttribute(depth,1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
