// Verification is a private preview even when a source has approved listings.
// Use only server-owned job state. Never infer readiness from a saved ID.
const stages = {
  detection: "Catalogue detection",
  import: "Product import",
  verification: "Price verification",
  retry: "Retrying failed items",
  complete: "Scan finished",
};
const issues = {
  "no-catalogue": ["No catalogue detected", "Check the website or connect an official feed.", "catalogue-connection"],
  "needs-access": ["Needs access", "Check the saved connection or supply a feed you can use.", "catalogue-connection"],
  empty: ["No products found", "Check which products the source includes.", "catalogue-connection"],
  partial: ["Scan incomplete", "Review the items skipped or blocked in this run.", "import-history"],
  "missing-mrp": ["Missing official MRP", "Provide official India prices for the remaining options.", "prices"],
  unreachable: ["Source temporarily unreachable", "Review the last attempt and try again when the source is available.", "import-history"],
  changed: ["Settings changed", "Start a new check with the saved settings.", "catalogue-connection"],
};

export const measured = n => Number.isSafeInteger(n) && n >= 0;
export function verificationView({ source, verification, jobs, failures, total }) {
  const latest = jobs[0];
  const pending = verification?.pending === true;
  const running = !!latest?.active;
  const problem = !pending && Object.hasOwn(issues, verification?.issue) ? issues[verification.issue] : null;
  const checked = total > 0 || !!verification?.lastGood || verification?.issue === "empty" ||
    (!verification && !!source.lastSuccess);
  const retryable = measured(verification?.retryable) ? verification.retryable : failures;
  const available = !source.paused && !pending && measured(source.revision);
  return {
    pending, checked, problem, retryable,
    stage: pending && verification.stage === "complete" ? "Verification queued" :
      Object.hasOwn(stages, verification?.stage) ? stages[verification.stage] : null,
    join: running && ["import", "sync"].includes(latest.mode),
    canVerify: available && !source.mrpAutomation?.expired &&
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
