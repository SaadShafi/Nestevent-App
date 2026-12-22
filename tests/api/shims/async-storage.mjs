const m = new Map();
export default {
  getItem: async (k) => m.get(k) ?? null,
  setItem: async (k, v) => void m.set(k, v),
  removeItem: async (k) => void m.delete(k),
  multiSet: async (pairs) => pairs.forEach(([k, v]) => m.set(k, v)),
  multiRemove: async (keys) => keys.forEach((k) => m.delete(k)),
};
