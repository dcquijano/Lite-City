import { villageRoads } from './Village.js';
import { BYWAYS } from './CoastRoad.js';
import { GRID, RUNWAY, lineC } from './CityLayout.js';
import { clamp } from '../utils/math.js';

// Share road endpoints with the traffic grid. The two taxiways are player-only.
const points = [], edges = [];
function point(x, z) {
  const node = { x, z, id: points.length, neighbors: [] };
  points.push(node);
  return node;
}
function join(a, b) {
  a.neighbors.push(b);
  b.neighbors.push(a);
  edges.push([a, b]);
}
let lastRow = [];
const north = new Map();
for (let j = GRID.north; j <= GRID.south; j++) {
  const row = [];
  for (let i = GRID.west; i <= GRID.east; i++) {
    const p = point(lineC(i), lineC(j));
    if (row.length) join(row.at(-1), p);
    if (lastRow.length) join(lastRow[row.length], p);
    else north.set(p.x, p);
    row.push(p);
  }
  lastRow = row;
}
let prev = point(RUNWAY.x0, RUNWAY.z);
for (const x of RUNWAY.links) {
  const p = point(x, RUNWAY.z);
  join(prev, p);
  join(p, north.get(x));
  prev = p;
}
join(prev, point(RUNWAY.x1, RUNWAY.z));

const intersections = new Map(points.map(p => [p.x+','+p.z,p]));
for (const path of [...BYWAYS,...villageRoads]) {
  let last;
  for (const {x,z} of path) {
    const key = x+','+z;
    const node = intersections.get(key) || point(x,z);
    intersections.set(key,node);
    if (last) join(last,node);
    last = node;
  }
}

function access(x, z) {
  let best, distance = Infinity;
  for (const edge of edges) {
    const [a, b] = edge;
    const dx=b.x-a.x, dz=b.z-a.z;
    const t=clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz),0,1);
    const px=a.x+t*dx, pz=a.z+t*dz;
    const d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < distance) { best = { x: px, z: pz, edge }; distance = d; }
  }
  return best;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Shortest centerline route between two projected points, plus the final walking leg. */
export function roadRoute(x, z, target) {
  const start = access(x, z), end = access(target.x, target.z);
  const path = [];
  if (start.edge !== end.edge) {
    const cost = new Float64Array(points.length).fill(Infinity);
    const parent = new Array(points.length);
    const frontier = new Set(start.edge);
    for (const p of frontier) cost[p.id] = dist(start, p);
    while (frontier.size) {
      let p;
      for (const q of frontier) if (!p || cost[q.id] < cost[p.id]) p = q;
      frontier.delete(p);
      for (const q of p.neighbors) {
        const d = cost[p.id] + dist(p, q);
        if (d >= cost[q.id]) continue;
        cost[q.id] = d;
        parent[q.id] = p;
        frontier.add(q);
      }
    }
    const [a, b] = end.edge;
    let p = cost[a.id] + dist(a, end) < cost[b.id] + dist(b, end) ? a : b;
    for (; p; p = parent[p.id]) path.unshift(p);
  }
  return [start, ...path, end, target].map(({ x, z }) => ({ x, z }));
}
