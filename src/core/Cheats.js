import { WEAPONS } from '../combat/Weapons.js';

export const codes = {
  HESOYAM: 'Heal, armor, repair and $250,000',
  GODMODE: 'Invincibility and no arrests',
  INFINITEAMMO: 'Unlimited ammo without reloading',
  CLEARWANTED: 'Clear all wanted stars',
  GUNS: 'All weapons and ammunition',
  GILLS: 'Unlimited air',
  SWAT: 'Four wanted stars',
  ARMY: 'Six wanted stars',
};

const toggles = new Map([['GODMODE','god'],['INFINITEAMMO','ammo'],['GILLS','oxygen']]);

export function applyCheat(g, input) {
  const code = input.trim().toUpperCase();
  const p = g.player;
  if (!Object.hasOwn(codes,code) || !p.alive) return null;
  const flag = toggles.get(code);
  if (flag) {
    g.cheats[flag] = !g.cheats[flag];
    if (flag === 'ammo') g.combat.reloading = false;
    if (g.cheats[flag] && flag !== 'ammo') {
      p.air = 100;
      p.surfacing = false;
    }
  } else if (code === 'HESOYAM') {
    p.heal(100);
    p.armor = 100;
    p.inVehicle?.repair();
    g.economy.add(250000,'cheat');
  } else if (code === 'GUNS') {
    for (const w of Object.values(WEAPONS)) {
      const reserve = Math.max(g.economy.weapons[w.id]?.reserve || 0, (w.packSize || 0)*8);
      g.economy.weapons[w.id] = {owned:true, mag:w.mag || 0, reserve};
    }
    g.combat.reloading = false;
  } else if (code === 'CLEARWANTED') {
    g.police.setWanted(0);
    g.police.reset();
    g.hud.setArrest(0);
  } else {
    g.police.setWanted(code === 'SWAT' ? 4 : 6);
  }
  g.hud.updateWeapon();
  return flag ? code + (g.cheats[flag] ? ' ON' : ' OFF') : codes[code];
}
