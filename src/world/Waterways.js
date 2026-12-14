import * as THREE from 'three';
import { onByway, shoreAt } from './CoastRoad.js';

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

export function insideChannel(x,z,extra=0) {
  if (Math.abs(x)<430 || Math.abs(x)>610) return false;
  for(const banks of WATERWAYS) {
    const f=(z-banks[0].z)/3, i=Math.floor(f);
    if(i<0 || i>=banks.length-1)continue;
    const a=banks[i],b=banks[i+1];
    if(x>=a.left+(b.left-a.left)*(f-i)-extra && x<=a.right+(b.right-a.right)*(f-i)+extra) return true;
  }
  return false;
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
        depth.push(Math.min(bridge?3.4:9,(right-left)*Math.min(j,8-j)/8));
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
