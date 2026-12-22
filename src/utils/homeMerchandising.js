import { toIST } from "./brandPromotions.js";

export const shelves = {
  featured: "Featured gear", women: "Women’s workout gear", men: "Men’s workout gear",
  accessories: "Accessories & essentials", brands: "Shop by brand", need: "Shop by need",
  new: "New arrivals", trending: "Trending now", budget: "Under ₹999",
  wellness: "Recovery and hydration", play: "GymDrobe Play",
};
export const keys = Object.keys(shelves);

export function readLayout(layout) {
  function screen(name) {
    const saved = layout?.[name];
    if (Array.isArray(saved) && saved.length === 6 &&
        keys.slice(0,6).every(id => saved.some(row => row?.id === id))) {
      return [...saved, ...keys.slice(6).map(id => ({ id, enabled: false }))]
        .map(row => ({ id: row.id, enabled: row.enabled, startsAt: toIST(row.startsAt), endsAt: toIST(row.endsAt) }));
    }
    if (!Array.isArray(saved) || saved.length !== keys.length ||
      !keys.every(id => saved.some(row => row?.id === id))) {
      return keys.map(id => ({ id, enabled: true, startsAt: "", endsAt: "" }));
    }
    return saved.map(row => ({ id: row.id, enabled: row.enabled,
      startsAt: toIST(row.startsAt), endsAt: toIST(row.endsAt) }));
  }
  return { mobile: screen("mobile"), desktop: screen("desktop"),
    style: { ribbon: "THE WORKOUT EDIT", palette: "peach", rotate: false, ...layout?.style } };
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
  if (!form.style?.ribbon?.trim() || /[<>₹%]|\b(discount|free|off|sale|in stock)\b/i.test(form.style.ribbon))
    throw new Error("Use an editorial heading. Add promotional offers through a campaign.");
  return { revision, style: form.style, mobile: screen(form.mobile), desktop: screen(form.desktop) };
}
