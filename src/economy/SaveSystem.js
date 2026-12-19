const BASE_KEY = 'litecity.save.v1';
const ACTIVE_SLOT_KEY = 'litecity.save.slot';
export const SLOT_COUNT = 3;

function clampSlot(slot) {
  const n = Number(slot);
  return Number.isInteger(n) && n >= 1 && n <= SLOT_COUNT ? n : 1;
}

/** Slot 1 keeps the original key so existing saves upgrade automatically. */
export function slotKey(slot = 1) {
  const n = clampSlot(slot);
  return n === 1 ? BASE_KEY : `${BASE_KEY}.slot${n}`;
}

export function backupKey(slot = 1) {
  return `${slotKey(slot)}.backup`;
}

function parseSave(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object' || d.v !== 1) return null;
    if (!d.economy || typeof d.economy !== 'object' || Array.isArray(d.economy)) return null;
    if (d.economy.vehicles != null && (!Array.isArray(d.economy.vehicles) ||
        d.economy.vehicles.some(v=>!v || typeof v.type !== 'string'))) return null;
    return d;
  } catch {
    return null;
  }
}

function summarize(d) {
  if (!d) return null;
  return {
    cash: d.economy?.cash ?? d.cash ?? 0,
    savedAt: d.savedAt,
    playTime: d.economy?.stats?.playTime ?? d.stats?.playTime ?? 0,
    missions: Object.values(d.missions || {}).filter((m) => m.completed).length,
  };
}

let currentSlot = 1;
try {
  currentSlot = clampSlot(localStorage.getItem(ACTIVE_SLOT_KEY) || 1);
} catch {
  currentSlot = 1;
}

/** Multi-slot localStorage persistence with automatic rolling backup and JSON import/export. */
export const SaveSystem = {
  get activeSlot() {
    return currentSlot;
  },

  setActiveSlot(slot) {
    currentSlot = clampSlot(slot);
    try {
      localStorage.setItem(ACTIVE_SLOT_KEY, String(currentSlot));
    } catch { /* ignore */ }
    return currentSlot;
  },

  has(slot = currentSlot) {
    return !!this.load(slot);
  },

  load(slot = currentSlot) {
    const s = clampSlot(slot);
    try {
      const primary = parseSave(localStorage.getItem(slotKey(s)));
      if (primary) return primary;
      const recovered = parseSave(localStorage.getItem(backupKey(s)));
      if (recovered) {
        console.warn(`Slot ${s} primary save unavailable — recovered from automatic backup.`);
        return recovered;
      }
      return null;
    } catch (e) {
      console.warn('Save load failed', e);
      return null;
    }
  },

  save(data, slot = currentSlot) {
    const s = clampSlot(slot);
    try {
      const key = slotKey(s);
      const existing = localStorage.getItem(key);
      if (parseSave(existing)) {
        try { localStorage.setItem(backupKey(s), existing); } catch { /* ignore quota on backup */ }
      }
      const payload = JSON.stringify({ ...data, v: 1, slot: s, savedAt: Date.now() });
      localStorage.setItem(key, payload);
      return true;
    } catch (e) {
      console.warn('Save failed', e);
      return false;
    }
  },

  clear(slot = currentSlot) {
    const s = clampSlot(slot);
    try {
      localStorage.removeItem(slotKey(s));
      localStorage.removeItem(backupKey(s));
    } catch { /* ignore */ }
  },

  info(slot = currentSlot) {
    return summarize(this.load(slot));
  },

  listSlots() {
    const out = [];
    for (let s = 1; s <= SLOT_COUNT; s++) {
      let hasBackup = false;
      try { hasBackup = !!parseSave(localStorage.getItem(backupKey(s))); } catch { /* ignore */ }
      out.push({ slot: s, active: s === currentSlot, info: this.info(s), hasBackup });
    }
    return out;
  },

  exportSlot(slot = currentSlot) {
    const d = this.load(slot);
    return d ? JSON.stringify(d, null, 2) : null;
  },

  importSlot(rawJson, slot = currentSlot) {
    const s = clampSlot(slot);
    const parsed = parseSave(rawJson);
    if (!parsed) {
      return { ok: false, error: 'Invalid save file. Choose a Lite City JSON save backup.' };
    }
    if (!this.save(parsed, s)) {
      return { ok: false, error: 'Could not write save to browser storage.' };
    }
    return { ok: true, slot: s, info: summarize(this.load(s)) };
  },
};
