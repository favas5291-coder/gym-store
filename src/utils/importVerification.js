// Verification is a private preview even when a source has approved listings.
// Use only server-owned job state. Never infer readiness from a saved ID.
const stages = {
  detection: "Catalogue detection",
  catalogue: "Catalogue access",
  import: "Product import",
  verification: "Price verification",
  retry: "Retrying failed items",
  complete: "Scan finished",
};
const issues = {
  "no-catalogue": ["No catalogue detected", "Check the website or connect an official feed.", "catalogue-connection"],
  "needs-access": ["Needs access", "This source restricted access. Use an approved feed or upload an official catalogue file.", "catalogue-connection"],
  "policy-unknown": ["Access policy unavailable", "The site’s access policy could not be read. Website checks are on hold. You can still use an official catalogue file.", "catalogue-connection"],
  credentials: ["Authorisation needed", "Reconnect the official account or update the saved authorisation.", "catalogue-connection"],
  homepage: ["Website address saved as a feed", "Review the website address and supply a catalogue URL or upload an official export.", "catalogue-connection"],
  empty: ["No products found", "Check which products the source includes.", "catalogue-connection"],
  partial: ["Scan incomplete", "Review the items skipped or blocked in this run.", "import-history"],
  "mrp-source": ["MRP source unavailable", "Product facts were saved. Reconnect the official price source or supply verified prices.", "prices"],
  "missing-mrp": ["Missing official MRP", "Provide official India prices for the remaining options.", "prices"],
  unreachable: ["Source temporarily unreachable", "Review the last attempt and try again when the source is available.", "import-history"],
  changed: ["Settings changed", "Start a new check with the saved settings.", "catalogue-connection"],
};

function problemFor(stage, issue, checked) {
  // Older jobs used "verification" before even reading a catalogue.
  // Direct the owner to price evidence only for a known product set.
  if (stage === "verification" && checked &&
      ["credentials", "needs-access", "policy-unknown", "unreachable", "no-catalogue"].includes(issue)) {
    return ["MRP source unavailable", "Review the official price source. Saved product details are separate.", "prices"];
  }
  return Object.hasOwn(issues, issue) ? issues[issue] : null;
}

const origins = { feed: "Feed", website: "Website", integration: "Integration", file: "File" };
const publicFields = new Set([
  "id", "sku", "gtin", "barcode", "name", "title", "brand", "category", "url", "currency",
  "price", "sourceprice", "suppliercost", "mrp", "stock", "availability", "options", "variants", "productid", "variantid",
  "flavour", "weight", "colour", "size", "pack", "image", "images", "description",
]);

// Render field names only. Never echo source bodies, feed links or error text.
export function connectionView(source, result) {
  let origin = "";
  try {
    const url = new URL(source.origin);
    if (url.protocol === "https:" && !url.username && !url.password) origin = url.origin;
  } catch { /* A saved source with an invalid URL still needs a repair action. */ }
  const valid = result?.valid === true && !result.issue;
  const fields = valid && Array.isArray(result?.fields)
    ? [...new Set(result.fields.filter(k => typeof k === "string" && publicFields.has(k.toLowerCase())))].slice(0, 10)
    : [];
  return {
    origin, valid, fields,
    type: Object.hasOwn(origins, result?.type) ? origins[result.type] :
      source.feed || source.platform === "feed" ? "Feed" : "Website",
    stage: Object.hasOwn(stages, result?.stage) ? stages[result.stage] : "Connection check",
    problem: !result || valid ? null : problemFor(result.stage, result.issue, false) ||
      ["Check incomplete", "Review the connection and test the saved settings again.", "catalogue-connection"],
  };
}

// A historical connection check must never replace the outcome of a newer job.
export function savedConnectionCheck(source, task) {
  const check = source.connectionCheck;
  if (!check || check.revision !== source.revision || task?.active || source.paused) return null;
  const checked = Date.parse(check.checkedAt);
  const latest = Date.parse(task?.updatedAt || task?.createdAt);
  return Number.isFinite(checked) && !(latest > checked) ? check : null;
}

export const measured = n => Number.isSafeInteger(n) && n >= 0;
export function verificationView({ source, verification, jobs, failures, total }) {
  const latest = jobs[0];
  const pending = verification?.pending === true;
  const running = !!latest?.active;
  const checked = total > 0 || !!verification?.lastGood || verification?.issue === "empty" ||
    (!verification && !!source.lastSuccess);
  const problem = pending ? null : problemFor(verification?.stage, verification?.issue, checked);
  const retryable = measured(verification?.retryable) ? verification.retryable : failures;
  const available = !source.paused && !pending && measured(source.revision);
  return {
    pending, checked, problem, retryable,
    stage: pending && verification.stage === "complete" ? "Verification queued" :
      !checked && problem?.[2] === "catalogue-connection" && verification?.stage === "verification" ? "Catalogue access" :
      Object.hasOwn(stages, verification?.stage) ? stages[verification.stage] : null,
    join: running && ["import", "sync"].includes(latest.mode),
    // The catalogue-only path may still collect facts when price approval has expired.
    canVerify: available &&
      (!running || ["import", "sync"].includes(latest.mode)),
    canRetry: available && !running && measured(retryable) && retryable > 0,
  };
}

// Posting an unchanged empty feed used to erase the detected platform.
// Preserve an explicit clear, omit all fields untouched by the editor.
export function connectionChanges(source, form) {
  const changes = { revision: source.revision };
  for (const key of ["feed","reservationUrl","webhookKey","credential","interval","currency",
    "defaultCategory","categoryMap","dispatchConfirmed","autoPublish","syncStock","importNew"]) {
    // Missing URL fields and redacted secrets start as empty inputs. Typing
    // then erasing a replacement must not remove an existing hidden secret.
    if (Object.hasOwn(form,key) && form[key] !== source[key] &&
        !(form[key] === "" && source[key] == null)) changes[key] = form[key];
  }
  return changes;
}
