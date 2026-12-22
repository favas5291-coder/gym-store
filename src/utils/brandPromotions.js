// Use wall-clock values in India even when an operator's browser is in another time zone.
const MINUTE = 60_000;
export const placements = {
  home: "Homepage", category: "Category", search: "Search", brand: "Brand store",
};

export function toIST(value) {
  if (value == null || value === "") return "";
  const epoch = new Date(value).getTime();
  return Number.isFinite(epoch) ? new Date(epoch + 330 * MINUTE).toISOString().slice(0, 16) : "";
}

function fromIST(value) {
  if (!value) return null;
  const date = new Date(value + ":00+05:30");
  if (toIST(date) !== value) throw new Error("Check the campaign date and time.");
  return date.toISOString();
}

export function newCampaign(brand = "", now = Date.now()) {
  return {
    name: "", brand, kind: "featured-brand", sponsored: false, headline: "", description: "",
    cta: "Shop collection", image: "", mobileImage: "", video: "", logo: "",
    category: "", productIds: [], placements: ["home"], priority: 50,
    startsAt: toIST(now), endsAt: toIST(now + 7 * 24 * 60 * MINUTE),
  };
}

export function editCampaign(record, duplicate = false, now = Date.now()) {
  const value = newCampaign(record.brand, now);
  for (const field of Object.keys(value)) {
    if (field !== "startsAt" && field !== "endsAt" && record[field] != null) value[field] = record[field];
  }
  if (duplicate) {
    value.name = (record.name.slice(0, 93) + " (copy)").trim();
  } else {
    value.startsAt = toIST(record.startsAt);
    value.endsAt = toIST(record.endsAt);
    value._id = record._id;
    value.version = record.version;
  }
  return value;
}

export function campaignBody(form) {
  const body = {};
  for (const key of Object.keys(newCampaign())) {
    body[key] = typeof form[key] === "string" ? form[key].trim() : form[key];
  }
  body.startsAt = fromIST(form.startsAt);
  body.endsAt = fromIST(form.endsAt);
  if (body.startsAt && body.endsAt && body.endsAt <= body.startsAt) {
    throw new Error("Choose an end after the start.");
  }
  if (!body.name || !body.brand) throw new Error("Enter a campaign name and brand.");
  if (form._id) body.version = form.version;
  if (form.priority === "" || !Number.isInteger(+form.priority) || +form.priority < 0 || +form.priority > 100) {
    throw new Error("Set priority between 0 and 100.");
  }
  body.priority = Number(form.priority);
  return body;
}

export function sharedSlots(form, campaigns) {
  if (!form.startsAt || !form.endsAt) return [];
  const normal = value => String(value || "").toLowerCase().trim().replace(/[-_\s]+/g, " ");
  return campaigns.filter(item =>
    item._id !== form._id && item.state === "published" &&
    toIST(item.startsAt) < form.endsAt && toIST(item.endsAt) > form.startsAt &&
    item.placements.some(slot => form.placements.includes(slot) &&
      (slot !== "category" || normal(item.category) === normal(form.category)) &&
      (slot !== "brand" || normal(item.brand) === normal(form.brand))));
}

export function changeBrand(form, brand) {
  return { ...form, brand, productIds: [], category: "", logo: "", image: "", mobileImage: "",
    video: "", headline: "", description: "", name: form.brand ? "" : form.name, cta: "Shop collection" };
}

export function createCopy(form) {
  const subject = [form.brand.trim(), form.category.trim()].filter(Boolean).join(" ");
  const copy = {
    name: (subject + " · Featured edit").slice(0, 100),
    headline: ("Discover " + subject).slice(0, 100),
    description: "Explore the " + subject + " collection on GymDrobe.",
    cta: "Shop collection",
  };
  return { ...form, ...Object.fromEntries(Object.entries(copy).filter(([k]) => !form[k].trim())) };
}

export function previewMedia(path) {
  if (typeof path !== "string" || /[\s\\]/.test(path)) return "";
  if (/^\/[^/]/.test(path)) return path;
  try {
    const url = new URL(path);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch { /* Ignore incomplete URLs while typing. */ }
  return "";
}

export function rate(metrics) {
  return metrics?.impressions > 0 && Number.isFinite(metrics.clicks)
    ? (100 * metrics.clicks / metrics.impressions).toFixed(1) + "%" : "—";
}

// Keys are IST calendar dates. Keep all arithmetic in UTC to avoid host DST.
export function monthStart(day, delta = 0) {
  const [year, month] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + delta, 1)).toISOString().slice(0, 10);
}

export function campaignMonth(day, rows) {
  const start = Date.parse(monthStart(day) + "T00:00:00Z");
  const next = Date.parse(monthStart(day, 1) + "T00:00:00Z");
  const days = [];
  const offset = (new Date(start).getUTCDay() + 6) % 7;
  for (let stamp = start; stamp < next; stamp += 86400000) {
    const key = new Date(stamp).toISOString().slice(0, 10);
    const midnight = stamp - 330 * MINUTE;
    const campaigns = rows.filter(item => ["paused", "published"].includes(item.state) &&
      Date.parse(item.startsAt) < midnight + 86400000 && Date.parse(item.endsAt) > midnight);
    days.push({ key, campaigns });
  }
  return { days, offset };
}
