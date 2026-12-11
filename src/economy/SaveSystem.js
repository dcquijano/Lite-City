const KEY = 'litecity.save.v1';

/** LocalStorage persistence for the player's progress. */
export const SaveSystem = {
  has() {
    try {
      return !!localStorage.getItem(KEY);
    } catch (e) {
      return false;
    }
  },
  load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (!d || d.v !== 1) return null;
      return d;
    } catch (e) {
      console.warn('Save corrupted', e);
      return null;
    }
  },
  save(data) {
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...data, v: 1, savedAt: Date.now() }));
      return true;
    } catch (e) {
      console.warn('Save failed', e);
      return false;
    }
  },
  clear() {
    try {
      localStorage.removeItem(KEY);
    } catch (e) { /* ignore */ }
  },
  info() {
    const d = this.load();
    if (!d) return null;
    return {
      cash: d.economy?.cash ?? d.cash ?? 0,
      savedAt: d.savedAt,
      playTime: d.economy?.stats?.playTime ?? d.stats?.playTime ?? 0,
      missions: Object.values(d.missions || {}).filter((m) => m.completed).length,
    };
  },
};
