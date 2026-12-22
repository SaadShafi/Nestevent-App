const m = new Map();
export const getItemAsync = async (k) => m.get(k) ?? null;
export const setItemAsync = async (k, v) => void m.set(k, v);
export const deleteItemAsync = async (k) => void m.delete(k);
