import { create } from 'zustand';

/** Organization types / categories the organizer typed in themselves; remembered for the session. */
type CustomOptionsState = {
  types: string[];
  categories: string[];
  addType: (t: string) => void;
  addCategory: (c: string) => void;
};

const append = (list: string[], v: string) => (list.some((x) => x.toLowerCase() === v.toLowerCase()) ? list : [...list, v]);

export const useOrgCustomOptions = create<CustomOptionsState>()((set) => ({
  types: [],
  categories: [],
  addType: (t) => set((s) => ({ types: append(s.types, t) })),
  addCategory: (c) => set((s) => ({ categories: append(s.categories, c) })),
}));

/** Merge option lists without case-insensitive duplicates, keeping the first spelling. */
export function mergeOptions(...lists: (readonly string[])[]) {
  const out: string[] = [];
  for (const list of lists) for (const v of list) if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
  return out;
}
