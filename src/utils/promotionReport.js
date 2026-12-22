// Export admin review data only. Neutralise spreadsheet formulas, including
// strings prefixed with whitespace, and escape embedded double quotes.
function cell(value) {
  const text = String(value ?? "");
  const safe = /^[\s\uFEFF]*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function promotionReport(rows, days = 90) {
  const header = ["Campaign", "Brand", "Sponsored", "State", "Placements", "Start UTC", "End UTC",
    "Window in days", "Impressions", "Clicks", "Click-through rate"];
  const lines = rows.map(row => {
    const { impressions, clicks } = row.metrics || {};
    const rate = Number.isFinite(clicks) && impressions > 0
      ? (100 * clicks / impressions).toFixed(2) + "%" : "";
    return [row.name, row.brand, row.sponsored ? "Yes" : "No", row.status, row.placements.join(", "),
      row.startsAt, row.endsAt, days, impressions, clicks, rate];
  });
  return [header, ...lines].map(line => line.map(cell).join(",")).join("\r\n") + "\r\n";
}

export function exportCampaigns(rows, days) {
  const blob = new Blob(["\uFEFF", promotionReport(rows, days)], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "gymdrobe-promotions-" + new Date().toISOString().slice(0, 10) + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
