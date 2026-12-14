// The panel's sections: their order, and which ones are on. No Herdr imports, so Node can test it.

export const NAMES = { agents: "Agents", limits: "Plan limits", usage: "Model usage" };
const DEFAULT = Object.keys(NAMES).map((id) => ({ id, on: true }));

/** The sections as { id, on }, top to bottom, from whatever was saved. What this version doesn't know is ignored, and
 *  what is missing goes last and is on. */
export function readSections(saved) {
  const found = new Map();
  for (const each of Array.isArray(saved) ? saved : []) {
    if (typeof each?.id === "string" && Object.hasOwn(NAMES, each.id) && !found.has(each.id)) found.set(each.id, { id: each.id, on: each.on !== false });
  }
  for (const each of DEFAULT) if (!found.has(each.id)) found.set(each.id, { ...each });
  return [...found.values()];
}

// These return the same list when nothing changes, so nothing is saved then.

/** `by` is -1 for up and 1 for down. */
export function moveSection(list, id, by) {
  const from = list.findIndex((each) => each.id === id), to = from + by;
  if (!list[from] || !list[to]) return list;
  const moved = [...list];
  [moved[from], moved[to]] = [moved[to], moved[from]];
  return moved;
}

export const switchSection = (list, id) => list.map((each) => (each.id === id ? { ...each, on: !each.on } : each));

export const isDefault = (list) => list.every((each, i) => each.on && each.id === DEFAULT[i].id);
export const resetSections = (list) => (isDefault(list) ? list : readSections());
