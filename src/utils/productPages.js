// The same listing can intentionally have a separate card for each colour.
// A swatch change, unlike an explicit card colour, never creates a new row.
export function cardIdentity(row) {
  return JSON.stringify([String(row.id ?? row._id), row.cardColor ?? row.selectedColor ?? row.colour ?? row.color ?? ""]);
}

export function distinctCards(rows) {
  const seen = new Set();
  return rows.filter(row => {
    const id = cardIdentity(row);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function emptyPage() {
  return { rows: [], ids: new Set(), visited: new Set(), cursor: null, nextPage: null,
    total: 0, consumed: 0, time: Date.now(), finished: false, error: null };
}

export function acceptPage(entry, data, details, normalize, limit = 12) {
  const count = data.products.length;
  const cursor = data.nextCursor;
  const numbered = Number.isSafeInteger(data.offset) && data.offset >= 0;
  const offset = numbered ? data.offset : entry.consumed;
  const consumed = offset + count;
  const total = Number.isSafeInteger(data.total) && data.total >= 0 ? data.total : undefined;
  if ((cursor != null && (typeof cursor !== "string" || !cursor || !count || entry.visited.has(cursor))) ||
      (numbered && entry.consumed > 0 && consumed <= entry.consumed && count)) {
    throw new Error("The catalogue changed while paging. Please retry.");
  }
  const rows = [];
  const added = new Set();
  for (const product of data.products) {
    const row = normalize(data.view === "cards" ? {...product, cardSummary: true} : product);
    if (!row?.isActive) continue;
    const id = cardIdentity(row);
    if (!entry.ids.has(id) && !added.has(id)) {
      added.add(id);
      rows.push(row);
    }
  }
  // Do not spin forever on an upstream that ignores a continuation.
  if (entry.rows.length && count && !rows.length) {
    throw new Error("The catalogue repeated a batch. Please retry.");
  }
  for (const id of added) entry.ids.add(id);
  if (cursor) entry.visited.add(cursor);
  if (!entry.consumed && numbered) entry.offset = offset;
  entry.rows = entry.rows.concat(rows);
  entry.consumed = consumed;
  entry.placement = data.placement;
  entry.cursor = cursor ?? null;
  entry.total = total ?? Math.max(entry.total, consumed);
  entry.nextPage = !cursor && count && consumed < total && (numbered || data.nextCursor === undefined)
    ? Math.floor(consumed / limit) + 1 : null;
  entry.finished = details || !!data.placement || !(entry.cursor || entry.nextPage);
  entry.paged = entry.paged || data.view === "cards" || !!cursor || numbered;
  entry.time = Date.now();
  return rows;
}

export function feedWindow(groups, centre, heights) {
  const first = Math.max(0, Math.min(centre - 2, groups - 5));
  const end = Math.min(groups, first + 5);
  let before = 0, after = 0;
  for (let i = 0; i < first; i++) before += heights[i] || heights[0] || 0;
  for (let i = end; i < groups; i++) after += heights[i] || heights[0] || 0;
  return { first, end, before, after };
}
