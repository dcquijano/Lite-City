// One set of survey points feeds the mesh, tire grip, races, atlas and GPS.
// Catmull–Rom interpolation keeps each junction exactly on its control point.
const survey = [
  [-420,210],[-466,208],[-534,177],[-575,78],[-639,-25],[-581,-140],
  [-595,-236],[-643,-350],[-594,-445],[-457,-514],[-345,-624],[-210,-606],
  [-95,-566],[62,-609],[237,-662],[404,-622],[508,-512],[535,-412],
  [579,-350],[639,-273],[599,-140],[648,-31],[615,81],[562,157],[474,210],[420,210],
];

function curve(points) {
  const road = [];
  const coord = (a,b,c,d,t) => b + t * 0.5 * (c-a + t*(2*a-5*b+4*c-d + t*(3*b-3*c+d-a)));
  for (let i = 0; i < points.length - 1; ++i) {
    const [a,b,c,d] = [points[i-1] ?? points[i],points[i],points[i+1],points[i+2] ?? points[i+1]];
    const count = Math.ceil(Math.hypot(c[0]-b[0], c[1]-b[1]) / 11);
    for (let k = 0; k < count; k++) {
      const value = j => coord(a[j],b[j],c[j],d[j],k/count);
      road.push({ x: value(0), z: value(1) });
    }
  }
  const [x,z] = points.at(-1);
  road.push({x,z});
  return road;
}

export const PARKWAY = curve(survey);
export const BYWAYS = [
  PARKWAY,
  curve([[-420,-140],[-470,-140],[-533,-173],survey[5]]),
  curve([[-420,-350],[-507,-342],[-555,-308],survey[7]]),
  curve([[-210,-490],[-210,-519],[-228,-566],survey[11]]),
  curve([[420,-350],[467,-348],[529,-321],survey[18]]),
  curve([[420,-140],[482,-138],[550,-108],survey[20]]),
];

// Index short road segments so surface samples during physics remain local.
const bins = new Map();
const key = (x,z) => Math.floor(x/48) + Math.floor(z/48)*64;
for (const path of BYWAYS) {
  path.forEach(({x,z},i) => {
    if (!i) return;
    const a = path[i-1], dx=x-a.x, dz=z-a.z;
    const seg = {a,dx,dz,inv:1/(dx*dx+dz*dz)};
    for(let u=Math.floor((Math.min(x,a.x)-16)/48);u<=Math.floor((Math.max(x,a.x)+16)/48);u++)
      for(let v=Math.floor((Math.min(z,a.z)-16)/48);v<=Math.floor((Math.max(z,a.z)+16)/48);v++) {
        const id=u+v*64;
        if (!bins.has(id)) bins.set(id,[]);
        bins.get(id).push(seg);
      }
  });
}
export function onByway(x,z,r=6.5) {
  const nearby = bins.get(key(x,z));
  if (nearby) for (const {a,dx,dz,inv} of nearby) {
    const u=x-a.x, v=z-a.z, t=Math.max(0, Math.min(1,(u*dx+v*dz)*inv));
    if ((u-dx*t)**2+(v-dz*t)**2 <= r*r) return true;
  }
  return false;
}

export function shoreAt(x) {
  // The engineered quay at Port Cobre and the lighthouse stay level.
  const tide = Math.min(1, Math.max(0, (175-x)/50, (x-420)/60));
  const shelf = Math.min(1,Math.max(0,(Math.abs(x)-420)/100));
  return 268 + tide * (9*Math.sin(x*0.025)+3*Math.sin(x*0.061)+shelf*22*Math.sin(x*0.029));
}

export function buildByways(R,{P,D}) {
  BYWAYS.forEach((path, index) => {
    const frames = path.map((p,i) => {
      const a=path[i-1]||p,b=path[i+1]||p, len=Math.hypot(b.x-a.x,b.z-a.z);
      return (w,y) => [p.x-(b.z-a.z)*w/len, y, p.z+(b.x-a.x)*w/len];
    });
    for (let i=1; i<frames.length; i++) {
      const a=frames[i-1], b=frames[i];
      function strip(builder,left,right,y,color) {
        const pts=[a(left,y),b(left,y),b(right,y),a(right,y)];
        builder.quad(...pts,color,pts.flatMap(([x,,z])=>[x/9,z/9]));
      }
      strip(R,6.5,-6.5,0.043 + (index ? 0.002 : 0),0xffffff);
      const junction = i===1 || i===path.length-1 ||
        (!index && BYWAYS.slice(1).some(link => Math.hypot(path[i].x-link.at(-1).x,path[i].z-link.at(-1).z)<16));
      if (junction) continue;
      for (const side of [-1,1]) {
        strip(P,5.95*side+0.1,5.95*side-0.1,0.057,0xe7e5da);
        if (!index && i%3===0) {
          const [x,,z]=b(side*7.6,0);
          D.box(x,0,z,0.14,0.78,0.14,0xe5e2d6);
          D.box(x,0.62,z,0.15,0.1,0.15,0xf58f27);
        }
      }
      if (i%2 || !index) strip(P,0.1,-0.1,0.058,0xf9bc46);
    }
  });
}
