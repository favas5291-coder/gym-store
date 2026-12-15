const valid = value => Number.isSafeInteger(value) && value >= 0;
const number = new Intl.NumberFormat("en-IN");
const india = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric",
  hour: "numeric", minute: "2-digit", hour12: true,
});

export function count(value) {
  return valid(value) ? number.format(value) : "Unknown";
}

export function stamp(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value))
    ? india.format(new Date(value)) + " IST" : "Unknown";
}

// Use only the server's applied policy. A completed check, price calculation
// or uploaded draft cannot change this snapshot.
export function evidence(report) {
  const {verifiedVariants, totalVariants, missingVariants, missingProducts} = report;
  const measured = valid(totalVariants) && valid(verifiedVariants) && verifiedVariants <= totalVariants;
  return {
    title: measured
      ? count(verifiedVariants) + " of " + count(totalVariants) + " variants verified"
      : "Verified variant count unknown",
    showBar: measured && totalVariants > 0,
    missing: valid(missingProducts) && valid(missingVariants)
      ? count(missingVariants) + (missingVariants === 1 ? " variant" : " variants") +
        " awaiting MRP across " + count(missingProducts) + (missingProducts === 1 ? " product" : " products")
      : "Missing MRP count unknown",
  };
}

export function nextStep(report, task, { paused, reviewReply, previewPending } = {}) {
  if (paused) return "Resume the brand connection to restart checks.";
  if (task === "reload") return "Refresh the review before applying changes.";
  if (task === "busy") return "Wait for the current check to finish.";
  if (task === "publish") return "Review the proposed changes above and confirm publication for eligible products.";
  if (task === "save" || task === "activate")
    return "Review and save the proposed settings. Paused items still need to pass their checks.";
  if (task === "supplier" || task === "terms") return "Review the supplier setup above.";
  if (reviewReply) return "Review the supplier reply in Advanced Settings and check the matched variants.";
  if (previewPending) return "Check the MRP source in Advanced Settings before applying changes.";
  if (report.missingVariants > 0) {
    const pages = report.pageOutcomes;
    if (pages?.conflict > 0)
      return "Resolve conflicting MRPs against the official India price list before applying it.";
    if (pages?.failed > 0)
      return "Some official page checks failed. Review source access and retry those checks, or connect a verified price list.";
    if (pages?.unrecorded > 0)
      return "Some page results are still unknown. Check verification progress or supply a verified list for the missing variants.";
    if (pages?.missing > 0 && valid(pages.missing) && pages.evidence === 0 &&
        pages.conflict === 0 && pages.failed === 0 && pages.unrecorded === 0)
      return "The checked product pages supplied no explicit MRP. Use one official India price list for the brand. Match each option by SKU or variant ID and review the prices before applying them.";
    return "Match the missing variants to official India MRPs by SKU or variant ID. Upload the completed list or connect a supplier feed.";
  }
  if (report.paused > 0) return "Review the remaining restrictions under Advanced Settings.";
  return null;
}
