import { GRID, lineC } from '../world/CityLayout.js';
import { clamp, dist2 } from '../utils/math.js';

// The ambulance uses the center of a two-way street. Both lanes remain usable
// while the crew is treating a patient. Stay on a straight, connected stretch.
export function responseRoute(game, patient) {
  const { layout, player, vehicles, peds } = game;
  const { x, z } = patient;
  if (layout.inWater(x, z) || layout.insideBuilding(x, z)) return null;
  const n = layout.nearestNode(x, z);
  const roads = [
    { x:clamp(x,lineC(GRID.west),lineC(GRID.east)), z:n.z, min:lineC(GRID.west), max:lineC(GRID.east), horizontal:true },
    { x:n.x, z:clamp(z,lineC(GRID.north),lineC(GRID.south)), min:lineC(GRID.north), max:lineC(GRID.south), horizontal:false },
  ];
  let best = null;
  for (const road of roads) {
    const along = road.horizontal ? road.x : road.z;
    for (const sign of [-1, 1]) {
      const dx = road.horizontal ? sign : 0, dz = road.horizontal ? 0 : sign;
      const length = sign > 0 ? along - road.min : road.max - along;
      const exit = road.max - road.min - length;
      const stop = { x:road.x - dx*7, z:road.z - dz*7 };
      const walk = Math.hypot(stop.x - x, stop.z - z);
      if (walk > 37 || length < 39) continue;
      let blocked = false;
      for (let s = 1; s < walk; s++) {
        const px = x + (stop.x-x)*s/walk, pz = z + (stop.z-z)*s/walk;
        if (layout.insideBuilding(px, pz, .4) || layout.inWater(px,pz)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      for (let approach = Math.min(82, length-4); approach >= 35; approach -= 6) {
        const sx = road.x - dx*approach, sz = road.z - dz*approach;
        if (dist2(sx,sz,player.x,player.z) < 30**2) continue;
        if (vehicles.list.some(v => v.active && v.distTo(sx,sz) < 5)) continue;
        if (peds.pool.some(p => p.active && dist2(sx,sz,p.x,p.z) < 6**2)) continue;
        // Prefer a clear run, especially if there is a stopped car across the scene.
        let score = walk + (exit < 42 ? 5 : 0) + (82-approach)*.08;
        const playerAlong=(player.x-sx)*dx+(player.z-sz)*dz;
        const playerAcross=Math.abs((player.x-sx)*dz-(player.z-sz)*dx);
        if(!player.inVehicle && playerAlong>0 && playerAlong<approach-7 && playerAcross<2.5)score+=10;
        for (const v of vehicles.list) {
          if (!v.active) continue;
          const vx = v.x-sx, vz = v.z-sz, f = vx*dx + vz*dz;
          if (f > 0 && f < approach && Math.abs(vx*dz-vz*dx) < 2.8) score += 6;
        }
        if (!best || score < best.score) {
          best = { x:sx, z:sz, dx, dz, stop, score, exit, approach };
        }
        break;
      }
    }
  }
  return best;
}

// Distance available in front of the bumper, including angled vehicles and
// crossing pedestrians. A stranded player must never be pushed by a kinematic van.
export function responseGap(game, van, dx, dz) {
  let gap = Infinity;
  const [width, length] = van.type.size;
  for (const v of game.vehicles.list) {
    if (v === van || !v.active || v.flooded) continue;
    const x = v.x - van.x, z = v.z - van.z, forward = dx*x + dz*z;
    if (forward <= 0 || forward > 32) continue;
    const s = Math.abs(dx*Math.cos(v.yaw) - dz*Math.sin(v.yaw));
    const c = Math.abs(dx*Math.sin(v.yaw) + dz*Math.cos(v.yaw));
    const [w, l] = v.type.size;
    if (Math.abs(dz*x - dx*z) < (width+w*c+l*s)/2 + .22) {
      gap = Math.min(gap, forward - (length+l*c+w*s)/2);
    }
  }
  function checkPerson(p) {
    const x = p.x - van.x, z = p.z - van.z;
    const f = dx*x + dz*z;
    if (f > 0 && Math.abs(dz*x - dx*z) < width/2 + .85) gap = Math.min(gap, f - length/2 - .4);
  }
  for (const p of game.peds.pool) if (p.active && (p.alive || p.awaitingMedic)) checkPerson(p);
  for (const p of game.police.cops) if (p.active && p.alive) checkPerson(p);
  if (!game.player.inVehicle) checkPerson(game.player);
  return gap;
}
