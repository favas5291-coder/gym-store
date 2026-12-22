import { toIST } from "./brandPromotions.js";

export const shelves = {
  featured: "Featured gear", women: "Women’s workout gear", men: "Men’s workout gear",
  accessories: "Accessories & essentials", brands: "Shop by brand", need: "Shop by need",
};
export const keys = Object.keys(shelves);

export function shelfOrder(layout, screen) {
  const rows = layout?.[screen];
  if (!Array.isArray(rows) || !rows.includes("featured") ||
      !rows.every(id => keys.includes(id)) || new Set(rows).size !== rows.length) return keys;
  return rows;
}

export function readLayout(layout) {
  function screen(name) {
    const saved = layout?.[name];
    if (!Array.isArray(saved) || saved.length !== keys.length ||
      !keys.every(id => saved.some(row => row?.id === id))) {
      return keys.map(id => ({ id, enabled: true, startsAt: "", endsAt: "" }));
    }
    return saved.map(row => ({ id: row.id, enabled: row.enabled,
      startsAt: toIST(row.startsAt), endsAt: toIST(row.endsAt) }));
  }
  return { mobile: screen("mobile"), desktop: screen("desktop") };
}

export function move(rows, from, to) {
  if (from === to || from < 0 || to < 0 || from >= rows.length || to >= rows.length) return rows;
  const next = rows.slice();
  const [entry] = next.splice(from, 1);
  next.splice(to, 0, entry);
  return next;
}

export function layoutBody(form, revision) {
  const iso = value => value ? new Date(value + ":00+05:30").toISOString() : null;
  function screen(rows) {
    return rows.map(({ id, enabled, startsAt, endsAt }) => {
      if (startsAt && endsAt && startsAt >= endsAt) throw new Error("Check the time range for " + shelves[id] + ".");
      return { id, enabled, startsAt: iso(startsAt), endsAt: iso(endsAt) };
    });
  }
  return { revision, mobile: screen(form.mobile), desktop: screen(form.desktop) };
}
