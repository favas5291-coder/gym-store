// Only public postal data goes to this optional directory. It cannot establish
// shipping availability or COD eligibility; both come from the checkout quote.
import { CITY_SEEDS, validIndianState } from "../data/indiaLocations.js";

const ORIGIN = "https://api.postalpincode.in";
const PIN_RE = /^[1-9]\d{5}$/;
const cache = new Map();
const TTL = 12 * 60 * 60 * 1000;

function locationName(input) {
  if (typeof input !== "string") return "";
  const name = input.trim();
  if (name.length > 100 || /^(?:NA|N\/A|null|unknown|not available|-)$/i.test(name)) return "";
  return name;
}

function postalTown(row) {
  const explicit = locationName(row.City) || locationName(row.Town);
  if (explicit) return explicit;
  const district = locationName(row.District);
  if (!district || district !== locationName(row.Block)) return "";
  const state = locationName(row.State);
  return CITY_SEEDS.some(([city, region]) => district === city && state === region) ? district : "";
}

export function normalizePostOfficeResponse(response) {
  if (!Array.isArray(response) || response[0]?.Status !== "Success" || !Array.isArray(response[0]?.PostOffice)) return [];
  const seen = new Set();
  return response[0].PostOffice
    .filter(row => row && (!row.Country || /^india$/i.test(String(row.Country).trim())))
    .map(row => ({
      locality: locationName(row.Name),
      district: locationName(row.District),
      city: postalTown(row),
      state: locationName(row.State),
      pin: String(row.Pincode || "").trim(),
      delivery: String(row.DeliveryStatus || "").toLowerCase() === "delivery",
    })).filter(row => {
      const key = [row.locality, row.district, row.city, row.state, row.pin].join("|").toLowerCase();
      if (!row.locality || !row.state || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// Accept only unambiguous suggestions. Never overwrite a saved, autofilled
// or edited value, even if a customer cleared it while the request was open.
export function postalAutofill(rows, current, edited = new Set()) {
  if (!rows.length) return {};
  const update = {};
  for (const field of ["state", "district", "city", "locality"]) {
    const candidate = rows[0][field];
    if (!candidate || edited.has(field) || String(current[field] || "").trim()) continue;
    if (field === "state" && !validIndianState(candidate)) continue;
    if (rows.every(row => row[field] === candidate)) update[field] = candidate;
  }
  return update;
}

async function load(path, signal) {
  signal?.throwIfAborted();
  const cached = cache.get(path);
  if (cached && Date.now() - cached.at < TTL) return cached.value;

  const internal = new AbortController();
  const onAbort = () => internal.abort();
  signal?.addEventListener("abort", onAbort, {once: true});
  const timer = setTimeout(() => internal.abort(), 5000);
  try {
    const res = await fetch(ORIGIN + path, {
      signal: internal.signal, headers: {Accept: "application/json"},
      credentials: "omit", referrerPolicy: "no-referrer"
    });
    if (!res.ok) throw new Error("Postal lookup is unavailable.");
    const value = normalizePostOfficeResponse(await res.json());
    internal.signal.throwIfAborted();
    if (value.length) {
      if (cache.size >= 100) cache.delete(cache.keys().next().value);
      cache.set(path, {at: Date.now(), value});
    }
    return value;
  } catch (error) {
    // A provider timeout must clear the loading state and permit manual entry.
    if (internal.signal.aborted && !signal?.aborted) throw new Error("Postal lookup timed out.");
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export async function lookupIndianPincode(pin, {signal} = {}) {
  const code = String(pin);
  if (!PIN_RE.test(code)) return [];
  const rows = await load(`/pincode/${code}`, signal);
  return rows.filter(row => row.pin === code);
}

export async function searchIndianPostOffices(term, {signal} = {}) {
  const query = String(term || "").trim();
  if (!/^[\p{L}\p{M} .'’-]{3,50}$/u.test(query)) return [];
  return load(`/postoffice/${encodeURIComponent(query.toLowerCase())}`, signal);
}
