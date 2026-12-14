import { catalogueOffer } from "./catalogueOffer.js";

const category = product => String(product.category || "").trim().toLowerCase();
const hydration = product => ["tumbler", "tumblers", "shaker bottle", "shaker bottles", "water bottles", "water bottle"].includes(category(product));
const bags = product => ["bag", "bags", "gym bags", "gym bag", "duffel bags"].includes(category(product));
const essentials = product => bags(product) || hydration(product) ||
  ["compression t-shirt", "joggers", "towels", "gym towels", "workout clothes", "gym shoes"].includes(category(product));
const productName = product => String(product.name || "").toLowerCase();

const relevant = test => product => test.test([product.category, product.subcategory, product.name].filter(Boolean).join(" "));
const training = relevant(/\b(joggers?|track ?pants?|t-?shirts?|hoodies?|leggings?|tank tops?|shorts?|sports bras?|gym wear|activewear|sweatpants?|skorts?)\b/i);

export const discoveryNeeds = [
  { id: "starting-gym", label: "Starting the gym", matches: essentials },
  { id: "carry-gear", label: "Carry my gear", matches: bags },
  { id: "stay-hydrated", label: "Stay hydrated", matches: hydration },
  { id: "muscle-building", label: "Build muscle", matches: relevant(/\b(protein(?! shaker)|creatine|weightlifting|dumbbells?|mass gainers?)\b/i) },
  { id: "running-essentials", label: "Running essentials", matches: relevant(/\b(running|marathon|trail run|jogging)\b/i) },
  { id: "activewear", label: "Everyday activewear", matches: training },
  { id: "home-workouts", label: "Home workouts", matches: relevant(/\b(home workouts?|resistance bands?|dumbbells?|kettlebells?|jump ropes?|skipping ropes?|exercise mats?|yoga mats?)\b/i) },
  { id: "recovery", label: "Recovery essentials", matches: relevant(/\b(recovery|massage|foam rollers?|electrolytes?|stretch straps?)\b/i) },
  { id: "women-training", label: "Women's training", matches: product => /^women(?:'s)?$/i.test(product.gender) && training(product) },
  { id: "gym-accessories", label: "Gym accessories", matches: product => bags(product) || hydration(product) || relevant(/\b(gym gloves|lifting straps?|wrist wraps?|towels?|lifting belts?|gym accessories)\b/i)(product) },
];

export const discoveryWorkouts = [
  { id: "strength-training", label: "Strength training", matches: product =>
    /\b(?:strength training|weightlifting|powerlifting)\b/i.test(product.name || "") },
  { id: "running", label: "Running", matches: product =>
    /\brunning (?:shoe|short|tee|top)s?\b/i.test(product.name || "") },
];

const refinements = [
  { id: "under-1000", label: "Items under ₹1,000 each", maxExclusive: 1000 },
  { id: "duffel", label: "Duffel bags", scope: bags,
    matches: product => /\bduff(?:el|le)\b/.test(productName(product)) },
  { id: "compression", label: "Compression fit", scope: product => category(product) === "compression t-shirt",
    matches: product => /\bcompression\b/.test(productName(product)) },
  { id: "700ml", label: "700 ml", scope: hydration,
    matches: product => /\b700\s*ml\b/i.test(product.name || "") },
  { id: "baggy", label: "Baggy fit", scope: product => category(product) === "joggers",
    matches: product => /\bbaggy\b/.test(productName(product)) },
];

export function discoveryLabel(id) {
  return [...discoveryNeeds, ...discoveryWorkouts, ...refinements].find(rule => rule.id === id)?.label;
}

export function discoveryConstraints(params) {
  const values = key => (params.get(key) || "").toLowerCase().split(",").map(value => value.trim()).filter(Boolean);
  return { available: true, colors: values("color"), sizes: values("size"),
    minimum: Number(params.get("minPrice")) || 0,
    maximum: params.has("maxPrice") ? Number(params.get("maxPrice")) : Infinity,
    ceiling: refinements.find(rule => rule.id === params.get("refine"))?.maxExclusive ?? Infinity };
}

function selectedOptions(options, raw) {
  if (!raw) return options?.length ? options : [null];
  const selected = raw.toLowerCase().split(",").map(value => value.trim());
  return (options || []).filter(value => selected.includes(value.toLowerCase()));
}

export function discoveryOffer(product, params) {
  if (product.isActive === false) return null;
  const categories = params.get("category")?.toLowerCase().split(",").map(key => key.trim());
  if (categories?.length && !categories.includes(category(product))) return null;
  for (const [key, rules] of [["need", discoveryNeeds], ["workout", discoveryWorkouts]]) {
    const id = params.get(key);
    if (id && !rules.find(rule => rule.id === id)?.matches(product)) return null;
  }
  const id = params.get("refine");
  const rule = refinements.find(entry => entry.id === id);
  if (id && (!rule || (rule.scope && !rule.scope(product)) || (rule.matches && !rule.matches(product)))) return null;
  const offer = catalogueOffer(product, selectedOptions(product.colors, params.get("color")),
    selectedOptions(product.sizes, params.get("size")), discoveryConstraints(params));
  return offer?.available && offer.price > 0 ? offer : null;
}

export function refinementChoices(products, params) {
  const choices = [];
  for (const rule of refinements) {
    const next = new URLSearchParams(params);
    next.set("refine", rule.id);
    if (products.some(product => discoveryOffer(product, next))) choices.push(rule);
  }
  return choices;
}
