export const priceMethods = {
  smart99: "Minimum ₹99 · End in 99",
  exact99: "Exact ₹99",
  fixed: "Custom fixed amount",
  percentage: "Percentage",
  manual: "Manual overrides only",
};
function paise(value) {
  const m = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(String(value).trim());
  if (!m) return NaN;
  return Number(m[1]) * 100 + Number((m[2] || "").padEnd(2, "0"));
}
export function suggestedPrice(
  value,
  {
    priceMode = "smart99",
    fixedAmount = 99,
    markup = 10,
    rounding = "paise",
  } = {},
) {
  const original = paise(value);
  if (!original || original > 1e10 || priceMode === "manual") return null;
  const base =
    priceMode === "fixed"
      ? paise(fixedAmount)
      : priceMode === "percentage"
        ? Math.round((original * paise(markup)) / 10000)
        : 9900;
  const raw = original + base;
  const total =
    priceMode === "smart99"
      ? Math.ceil((raw + 100) / 10000) * 10000 - 100
      : priceMode === "percentage" && rounding === "rupee"
        ? Math.round(raw / 100) * 100
        : raw;
  return Number.isSafeInteger(total) && total <= 1e10
    ? { original, base, extra: total - raw, total }
    : null;
}
export const rupees = (p) =>
  p == null
    ? "—"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }).format(p / 100);
export function editorSource(value) {
  const quote = suggestedPrice(value);
  return {
    sourceSellingPrice: String(value),
    price: quote ? String(quote.total / 100) : "",
    discount: "0",
  };
}
