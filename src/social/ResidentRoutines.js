/**
 * Named harbor residents with time-of-day routines, weather/transit/closure
 * adaptations, and distance-independent simulation (only rendered when nearby).
 */
export const RESIDENT_DEFS = [
  {
    id: 'mateo',
    name: 'Mateo Silva',
    role: 'Dock Worker',
    outfit: { shirt: 0x1d4ed8, pants: 0x1e293b, hat: 'cap', hatColor: 0xf59e0b, style: 'jacket' },
    schedule: [
      { from: 6, to: 12, label: 'Marina Pier shift', x: 118, z: 244, outdoor: true },
      { from: 12, to: 13.5, label: 'Lunch at Marina Café', x: 23, z: 196, outdoor: false },
      { from: 13.5, to: 19, label: 'Harbor crane & dock', x: 118, z: 256, outdoor: true },
      { from: 19, to: 30, label: 'Home at Sunset House', x: -140, z: 196, outdoor: false },
    ],
  },
  {
    id: 'elena',
    name: 'Elena Park',
    role: 'Café Server',
    outfit: { shirt: 0x1e8e8e, pants: 0x243442, hat: 'none', style: 'tee', hairStyle: 'long' },
    schedule: [
      { from: 7, to: 14, label: 'Morning counter at Marina Café', x: 23, z: 196, outdoor: false },
      { from: 14, to: 17, label: 'Restock at Pier Market', x: -35, z: 196, outdoor: false },
      { from: 17, to: 22, label: 'Evening rush at Marina Café', x: 23, z: 196, outdoor: false },
      { from: 22, to: 31, label: 'Off shift at Sunset House', x: -140, z: 196, outdoor: false },
    ],
  },
  {
    id: 'devon',
    name: 'Devon Brooks',
    role: 'Commuter',
    outfit: { shirt: 0x4a6b2f, pants: 0x1b1b1f, hat: 'none', style: 'blazer' },
    schedule: [
      { from: 6.5, to: 9, label: 'Waiting for Coastliner', x: -175, z: 214.4, outdoor: true, transit: true },
      { from: 9, to: 17, label: 'Working downtown', x: 0, z: 140, outdoor: false },
      { from: 17, to: 20, label: 'Evening walk on Marina Pier', x: 118, z: 248, outdoor: true },
      { from: 20, to: 30.5, label: 'Home near Harbor West', x: -175, z: 205, outdoor: false },
    ],
  },
];

function pickSlot(schedule, hour) {
  const h = ((hour % 24) + 24) % 24;
  for (const s of schedule) {
    const start = s.from % 24;
    const end = s.to % 24;
    if (start < end ? (h >= start && h < end) : (h >= start || h < end)) {
      return s;
    }
  }
  return schedule[schedule.length - 1];
}

export class ResidentRoutines {
  constructor() {
    this.residents = RESIDENT_DEFS.map((def) => ({
      ...def,
      x: def.schedule[0].x,
      z: def.schedule[0].z,
      yaw: 0,
      speed: 0,
      targetX: def.schedule[0].x,
      targetZ: def.schedule[0].z,
      activity: def.schedule[0].label,
      sheltered: false,
      visible: false,
    }));
  }

  getById(id) {
    return this.residents.find((r) => r.id === id) || null;
  }

  step(dt, { hour = 12, rainF = 0, roadClosed = false, busDelayed = false } = {}) {
    for (const r of this.residents) {
      const slot = pickSlot(r.schedule, hour);
      let tx = slot.x;
      let tz = slot.z;
      let label = slot.label;
      let sheltered = false;

      if (rainF > 0.4 && slot.outdoor) {
        tx = 23;
        tz = 196;
        label = `${slot.label} (sheltering from rain)`;
        sheltered = true;
      } else if (slot.transit && (roadClosed || busDelayed)) {
        tx = -175;
        tz = 205;
        label = roadClosed ? 'Diverting around road closure' : 'Waiting under awning (bus delayed)';
        sheltered = true;
      }

      r.targetX = tx;
      r.targetZ = tz;
      r.activity = label;
      r.sheltered = sheltered;

      const dx = tx - r.x;
      const dz = tz - r.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.25 && dt > 0) {
        const move = Math.min(dist, 2.2 * dt);
        r.x += (dx / dist) * move;
        r.z += (dz / dist) * move;
        r.yaw = Math.atan2(dx, dz);
        r.speed = 1.6;
      } else {
        r.speed = 0;
      }
    }
  }
}
