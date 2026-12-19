import { VEHICLE_TYPES } from '../vehicles/VehicleTypes.js';
import { Economy } from './Economy.js';

const BASE_KEY = 'litecity.save.v1';
const ACTIVE_SLOT_KEY = 'litecity.save.slot';
export const SLOT_COUNT = 3;

const KNOWN_MISSION_IDS = new Set([
  'solara', 'freight', 'coldchain', 'pacific', 'crown', 'lastlight', 'lastferry',
  'strip', 'switchbacks', 'ridge',
  'coastliner', 'package', 'taxi', 'race', 'collect', 'escape', 'dash',
]);

const CHECKPOINT_MAX_STAGE = {
  solara: 1,
  freight: 1,
  coldchain: 1,
  pacific: 1,
  crown: 2,
  lastlight: 1,
  coastliner: 5,
  lastferry: 2,
};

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

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Validates a raw JSON string or save object against the versioned Lite City v1 schema.
 * Returns { ok: true, data } or { ok: false, data: null, error: string }.
 */
export function validateSave(raw) {
  let d = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return { ok: false, data: null, error: 'Save file is empty.' };
    try {
      d = JSON.parse(raw);
    } catch {
      return { ok: false, data: null, error: 'Invalid JSON syntax in save file.' };
    }
  }
  if (!isPlainObject(d)) {
    return { ok: false, data: null, error: 'Save root must be a JSON object.' };
  }
  if (d.v !== 1) {
    return { ok: false, data: null, error: `Unsupported save version "${String(d.v ?? 'none')}" (expected 1).` };
  }
  if (!isPlainObject(d.economy)) {
    return { ok: false, data: null, error: 'Save file is missing economy data.' };
  }
  if (d.economy.cash != null && (typeof d.economy.cash !== 'number' || !Number.isFinite(d.economy.cash) || d.economy.cash < 0)) {
    return { ok: false, data: null, error: 'Invalid cash amount in save file.' };
  }
  if (d.economy.ownedClothes != null && !Array.isArray(d.economy.ownedClothes)) {
    return { ok: false, data: null, error: 'Invalid clothing inventory array in save file.' };
  }
  if (d.economy.vehicles != null) {
    if (!Array.isArray(d.economy.vehicles)) {
      return { ok: false, data: null, error: 'Invalid vehicles list in save file.' };
    }
    for (let i = 0; i < d.economy.vehicles.length; i++) {
      const v = d.economy.vehicles[i];
      if (!isPlainObject(v) || typeof v.type !== 'string') {
        return { ok: false, data: null, error: `Invalid vehicle entry at index ${i}.` };
      }
      if (!Object.hasOwn(VEHICLE_TYPES, v.type)) {
        return { ok: false, data: null, error: `Unknown vehicle type "${v.type}".` };
      }
      if ((v.x != null && (typeof v.x !== 'number' || !Number.isFinite(v.x))) ||
          (v.z != null && (typeof v.z !== 'number' || !Number.isFinite(v.z)))) {
        return { ok: false, data: null, error: `Invalid coordinates on vehicle "${v.type}".` };
      }
      if (v.fuel != null && (typeof v.fuel !== 'number' || !Number.isFinite(v.fuel) || v.fuel < 0 || v.fuel > 1)) {
        return { ok: false, data: null, error: `Invalid fuel level on vehicle "${v.type}".` };
      }
    }
  }
  for (const key of ['properties', 'collected', 'relics']) {
    if (d[key] != null && !Array.isArray(d[key])) {
      return { ok: false, data: null, error: `Invalid "${key}" array in save file.` };
    }
  }
  if (d.pos != null) {
    if (!isPlainObject(d.pos) ||
        typeof d.pos.x !== 'number' || !Number.isFinite(d.pos.x) ||
        typeof d.pos.z !== 'number' || !Number.isFinite(d.pos.z) ||
        (d.pos.yaw != null && (typeof d.pos.yaw !== 'number' || !Number.isFinite(d.pos.yaw)))) {
      return { ok: false, data: null, error: 'Invalid player position in save file.' };
    }
  }
  if (d.missions != null) {
    if (!isPlainObject(d.missions)) {
      return { ok: false, data: null, error: 'Invalid missions progress map in save file.' };
    }
    for (const id of Object.keys(d.missions)) {
      if (!KNOWN_MISSION_IDS.has(id)) {
        return { ok: false, data: null, error: `Unknown mission "${id}" in save file.` };
      }
    }
  }
  if (d.checkpoint != null) {
    const cp = d.checkpoint;
    if (!isPlainObject(cp) || typeof cp.id !== 'string' || !KNOWN_MISSION_IDS.has(cp.id)) {
      return { ok: false, data: null, error: `Unknown mission checkpoint "${String(cp?.id ?? 'none')}".` };
    }
    const maxStage = CHECKPOINT_MAX_STAGE[cp.id];
    if (maxStage == null || !Number.isInteger(cp.stage) || cp.stage < 0 || cp.stage > maxStage) {
      return { ok: false, data: null, error: `Checkpoint stage out of range for mission "${cp.id}".` };
    }
    if (cp.route != null && cp.route !== 'bus' && cp.route !== 'boat') {
      return { ok: false, data: null, error: `Invalid checkpoint route "${String(cp.route)}".` };
    }
    if (cp.completedStopIds != null && !Array.isArray(cp.completedStopIds)) {
      return { ok: false, data: null, error: 'Invalid checkpoint completedStopIds array.' };
    }
  }
  return { ok: true, data: d, error: null };
}

function parseSave(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const res = validateSave(raw);
  return res.ok ? res.data : null;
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
    const check = validateSave(rawJson);
    if (!check.ok) {
      return { ok: false, error: check.error };
    }
    try {
      const tempEconomy = new Economy();
      tempEconomy.fromJSON(check.data.economy);
    } catch {
      return { ok: false, error: 'Save file failed temporary economy validation.' };
    }
    if (!this.save(check.data, s)) {
      return { ok: false, error: 'Could not write save to browser storage.' };
    }
    return { ok: true, slot: s, info: summarize(this.load(s)) };
  },
};
