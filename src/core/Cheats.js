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
const CODE_KEYS = Object.keys(codes).sort((a, b) => b.length - a.length);
const MAX_CODE_LEN = Math.max(...CODE_KEYS.map((k) => k.length));

/** Extracts an uppercase A-Z letter from a KeyboardEvent `key` or `code`, or '' if not a letter. */
function toLetter(keyOrCode) {
  if (typeof keyOrCode !== 'string') return '';
  if (/^[a-zA-Z]$/.test(keyOrCode)) return keyOrCode.toUpperCase();
  if (/^Key[A-Z]$/.test(keyOrCode)) return keyOrCode[3];
  return '';
}

/**
 * Rolling keyboard buffer that recognizes cheat codes typed directly during live gameplay
 * (GTA-style) without opening any menu or input box.
 */
export class CheatBuffer {
  constructor(timeoutMs = 2500) {
    this.timeoutMs = timeoutMs;
    this.buffer = '';
    this.lastAt = 0;
  }

  clear() {
    this.buffer = '';
    this.lastAt = 0;
  }

  /** Push a key press; returns the matched cheat code string or null. */
  push(keyOrCode, now = Date.now()) {
    const ch = toLetter(keyOrCode);
    if (!ch) return null;
    if (this.buffer && now - this.lastAt > this.timeoutMs) this.buffer = '';
    this.lastAt = now;
    this.buffer = (this.buffer + ch).slice(-MAX_CODE_LEN);
    for (const code of CODE_KEYS) {
      if (this.buffer.endsWith(code)) {
        this.buffer = '';
        return code;
      }
    }
    return null;
  }
}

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
