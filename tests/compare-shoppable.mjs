// Publish every paired sample and measure relative regressions only after the median of three trials.
import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
const [dir, base, head] = process.argv.slice(2);
assert.ok(
  dir && base && head,
  "Expected output directory, base revision and candidate revision",
);
const median = (values) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
function samples(row) {
  const r = row.result;
  if (!r) return {};
  const card = r.cards[0],
    rowEnd = r.cards.length >= 2 ? Math.max(...r.cards.map((x) => x.at)) : null;
  const wire = row.network.filter((e) => e.kind === "Document")[0];
  const completed = wire
    ? row.network.filter(
        (e) =>
          e.end && (e.end - wire.start) * 1000 <= r.endObservation && !e.error,
      )
    : null;
  const completedSize = (kind) =>
    completed
      ?.filter((e) => e.kind === kind)
      .reduce((sum, e) => sum + (e.bytes || 0), 0);
  function typed(record) {
    if (!record) return {};
    const inputs = record.inputs.filter((s) => s.term);
    return {
      keyPaint: median(inputs.map((x) => x.ms)),
      slowestKey: Math.max(...inputs.map((x) => x.ms)),
      price: record.suggestion.at - record.submit,
    };
  }
  const outside = typed(r.outsideFirstEight),
    ordinary = typed(r.blackGymTee);
  const catalogueRequest = r.resources.find((e) =>
    /\/api\/products(?:\?|$)/.test(e.url),
  );
  const photoRequest = card && r.resources.find((e) => e.url === card.src);
  return {
    belowFold: r.belowFold ? 1 : 0,
    firstCard: card && !r.belowFold ? card.at - r.start : null,
    firstShoppableProduct: !r.belowFold && r.cards.length
      ? Math.min(...r.cards.map((item) => item.at)) - r.start
      : null,
    firstRow: r.belowFold || rowEnd === null ? null : rowEnd - r.start,
    routeReady: r.ready?.at,
    viewerResponse: r.viewer ? r.viewer.at - r.viewerTap : null,
    viewerPhoto: r.viewerPhoto ? r.viewerPhoto.at - r.viewerTap : null,
    typing: outside.keyPaint,
    slowestKey: outside.slowestKey,
    pricedSuggestion: outside.price,
    blackTeeTyping: ordinary.keyPaint,
    blackTeePrice: ordinary.price,
    lcp: r.lcp,
    cls: r.cls,
    // CDP document headers include its 150ms applied link delay. Chromium's
    // NavigationTiming may expose the localhost origin wait without that delay.
    ttfb: wire?.headers ? (wire.headers - wire.start) * 1000 : r.ttfb,
    navigationResponseStart: r.ttfb,
    // ResourceTiming on WebKit can hide cross-origin bytes; publish null instead of guessing.
    bytes: completed?.reduce((sum, e) => sum + (e.bytes || 0), 0),
    imageBytes: completedSize("Image"),
    scriptBytes: completedSize("Script"),
    imageCount: completed?.filter((e) => e.kind === "Image").length,
    scriptCount: completed?.filter((e) => e.kind === "Script").length,
    catalogueRequestedAt: catalogueRequest?.start,
    catalogueHeadersAt: catalogueRequest?.headers || null,
    catalogueFinishedAt: catalogueRequest?.end,
    firstImageStart: photoRequest?.start,
    firstImageEnd: photoRequest?.end,
    firstImageDecode: card?.decodedAt,
    linkVerified: r.linkConfirmed?.latencyMs,
    firstCardDom: r.dom[0] ? r.dom[0].at - r.start : null,
  };
}
const groups = new Map(),
  failures = [];
for (const file of await readdir(dir)) {
  if (!file.endsWith(".jsonl")) continue;
  for (const line of (await readFile(path.join(dir, file), "utf8"))
    .trim()
    .split("\n")) {
    if (!line) continue;
    const r = JSON.parse(line);
    if (![base, head].includes(r.revision)) continue;
    const key = [r.profile, r.route, r.cache].join("/");
    if (!groups.has(key)) groups.set(key, { [base]: [], [head]: [] });
    groups
      .get(key)
      [r.revision].push({ trial: r.trial, error: r.error, values: samples(r) });
    if (r.revision === head && r.result?.belowFold) failures.push([key, head, r.trial, "A priced result required scrolling"]);
    if (r.error)
      failures.push([key, r.revision, r.trial, r.error.split("\n")[0]]);
  }
}
assert.ok(groups.size, "No comparison samples found");
const comparison = {
  base,
  head,
  environment:
    "Browser lab. Timings are milliseconds and sizes are encoded wire bytes through the observation milestone.",
  criteria: {
    regression:
      "Candidate median first card or first row exceeds the base by both 250 ms and 15% across at least three paired trials.",
    absolute:
      "Chromium mobile cold first row <= 5000ms, warm <= 3000ms on the fixed test fixture. Home clock begins upon approach; direct navigation begins at timeOrigin.",
    correct:
      "First two expected product cards must show decoded matching photography, a visible matching name, authoritative fixture price and unobstructed link; alternating trials tap both, verify route and matching PDP heading.",
  },
  rows: [],
  failures,
};
for (const [key, buckets] of groups) {
  const [profile, route, cache] = key.split("/");
  const a = buckets[base],
    b = buckets[head];
  const trialKeys = (x) => x.map((v) => v.trial).sort((m, n) => m - n);
  if (
    a.length < 3 ||
    a.length !== b.length ||
    new Set(trialKeys(a)).size !== a.length ||
    String(trialKeys(a)) !== String(trialKeys(b))
  ) {
    failures.push([
      key,
      "incomplete or unpaired trials",
      trialKeys(a),
      trialKeys(b),
    ]);
  }
  const metrics = {};
  for (const metric of new Set(
    [...a, ...b].flatMap((row) => Object.keys(row.values)),
  )) {
    const before = a.map((r) => r.values[metric] ?? null),
      after = b.map((r) => r.values[metric] ?? null);
    const needsFullSample = ["firstShoppableProduct", "firstCard", "firstRow"].includes(metric);
    const comparableMedian = values => needsFullSample && values.some(value => value === null) ? null : median(values);
    const from = comparableMedian(before),
      to = comparableMedian(after);
    if (from === null && to === null) continue;
    metrics[metric] = {
      before,
      after,
      baselineMedian: from,
      candidateMedian: to,
      change: from !== null && to !== null ? to - from : null,
      percent: from && to !== null ? ((to - from) * 100) / from : null,
    };
  }
  for (const name of ["firstShoppableProduct", "firstCard", "firstRow"]) {
    const v = metrics[name];
    if (v?.change > 250 && v.percent > 15)
      failures.push([key, name, "relative regression", v.change, v.percent]);
  }
  if (
    /^mobile/.test(profile) &&
    metrics.firstRow?.candidateMedian > (cache === "cold" ? 5000 : 3000)
  )
    failures.push([
      key,
      "firstRow",
      "absolute budget",
      metrics.firstRow.candidateMedian,
    ]);
  comparison.rows.push({ profile, route, cache, metrics });
}
await writeFile(
  path.join(dir, "comparison.json"),
  JSON.stringify(comparison, null, 2),
);
console.table(
  comparison.rows.map((row) => ({
    profile: row.profile,
    route: row.route,
    cache: row.cache,
    base: Math.round(
      row.metrics.firstCard?.baselineMedian ??
        row.metrics.routeReady?.baselineMedian ??
        row.metrics.pricedSuggestion?.baselineMedian,
    ),
    candidate: Math.round(
      row.metrics.firstCard?.candidateMedian ??
        row.metrics.routeReady?.candidateMedian ??
        row.metrics.pricedSuggestion?.candidateMedian,
    ),
    firstRow: row.metrics.firstRow
      ? Math.round(row.metrics.firstRow.candidateMedian)
      : null,
  })),
);
if (failures.length) {
  console.error(failures);
  if (process.env.SHOPPABLE_ASSERT === "1") process.exitCode = 1;
}
