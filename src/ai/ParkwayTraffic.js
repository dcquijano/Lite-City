import { PARKWAY } from '../world/CoastRoad.js';

// Use the same smoothed tangent as the road mesh. The two lanes travel
// opposite ways around the coast and join the grid at opposite harbor ends.
function makeLane(path, d) {
  const lane = path.map((p, i) => {
    const a = path[i - 1] || p, b = path[i + 1] || p;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
    return { x: p.x - dz * 3.2, z: p.z + dx * 3.2, dir: [dx, dz] };
  });
  return { lane, d, start: path[0], end: path.at(-1) };
}

const routes = [makeLane(PARKWAY, 2), makeLane([...PARKWAY].reverse(), 0)];

// Straight-ahead departures from the outermost waterfront junctions only.
// Keep fresh ambient traffic off the course during the two mountain races.
export function coastExit(node, d, mission) {
  if (mission?.active?.def?.rivals) return null;
  return routes.find(r => d === r.d && node.x === r.start.x && node.z === r.start.z);
}

export function coastSlots(player, add, mission) {
  if (mission?.active?.def?.rivals) return;
  if (Math.abs(player.x) < 270 && player.z > -380) return;
  for (const road of routes) {
    // Wide gaps leave room to drive between cars on a winding road.
    for (let pi = 3; pi < road.lane.length - 5; pi += 4) {
      const { x, z, dir } = road.lane[pi];
      add({ x, z, dir, road, pi: pi + 1, d: road.d });
    }
  }
}

// Advance on projected distance, so missing a waypoint by less than one
// car length never sends a driver in a circle to chase a point behind it.
export function coastTarget(v) {
  const a = v.aiData, lane = a.road.lane;
  while (a.pi < lane.length - 4) {
    const p = lane[a.pi];
    if ((p.x - v.x) * p.dir[0] + (p.z - v.z) * p.dir[1] > 5) return p;
    a.pi++;
  }
  return null;
}
