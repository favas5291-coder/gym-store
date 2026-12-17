// Local Vite + controlled API replies. No real admin access or supplier orders.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createServer } from "vite";
import { chromium, webkit } from "playwright";

const port = 19317;
const root = "http://127.0.0.1:" + port;
process.env.VITE_API_URL = root + "/api";
process.env.VITE_API_FALLBACK = "false";
const output = process.env.GYMDROBE_OPERATIONS_PROOF || "test-results/operations";
const engine = process.env.GYMDROBE_PARTNER_BROWSER === "webkit" ? webkit : chromium;
const server = await createServer({
  logLevel: "error",
  cacheDir: "node_modules/.vite-operations",
  server: { host: "127.0.0.1", port, strictPort: true },
});
let browser;
const now = new Date().toISOString();
const finance = {
  sales: 489900,
  received: 350000,
  purchases: 295000,
  estimatedOutstandingCosts: 50000,
  gateway: 1800,
  refunds: 0,
  shipping: 6000,
  expenses: null,
  estimatedContribution: 22900,
  realizedContribution: null,
  reimbursed: 0,
  grossMarkup: 39200,
  codAdvances: 0,
  codDue: 139900,
};
const counts = {
  brands: 2,
  products: 51,
  variants: 233,
  purchasable: 42,
  visible: 48,
  missingMRP: 6,
  restocked: 6,
  partial: 4, sold: 6, discontinued: 0, unknown: 0, awaiting: 6,
  priceConflicts: 0, offers: 8, stockSignals: 1,
  paid: 2, shipped: 1, awaitingConfirmation: 1,
  caseOpened: 8, caseVerified: 7, caseReopened: 1, caseEscalated: 2,
  orders: 4,
  delivered: 1,
  purchased: 3,
  attention: 1,
  automaticPurchase: 2,
  unresolvedCosts: 2,
  cancelled: 0,
  returns: 0,
};
const brand = {
  id: "b1",
  brand: "Motion Supply",
  connected: true,
  directShipping: true,
  enabled: false,
  spentTodayPaise: 0,
  preference: "manual", generation: 0, waitMinutes: 0,
};
const purchase = {
  liveEnabled: false,
  paused: false,
  lastCheck: now,
  counts: { review: 0, uncertain: 1, submitted: 0, purchased: 3 },
  brands: [
    brand,
    { id: "b2", brand: "Field Studio", connected: false, directShipping: false, enabled: false },
  ],
  issues: [
    {
      orderNumber: "GD-721",
      brand: brand.brand,
      status: "uncertain",
      reason: "Confirm the supplier receipt.",
      updatedAt: now,
    },
  ],
};
const roles = [
  "Brand research",
  "Product listing",
  "Pricing",
  "Inventory",
  "Purchasing",
  "Delivery",
  "Customer support",
  "Finance",
  "Checkout quality",
  "Operations supervision",
  "Payments",
].map((name, i) => ({
  name,
  id: name.toLowerCase().split(" ").pop(),
  status: ["Active", "Processing", "Active", "Active", "Off", "Waiting", "Needs review", "Active", "Needs review", "Active", "Needs review"][i],
  department: ["Catalogue", "Catalogue", "Commerce", "Commerce", "Fulfilment", "Fulfilment",
    "Service", "Finance", "Quality", "Operations", "Finance"][i],
  cadence: "Every 30 minutes",
  action: "Review checkout readiness.",
  heartbeat: now,
  lastWork: now,
  detail: "Test report",
}));
const heads = [
  ["pricing", "Pricing and MRP", "Pricing lead"],
  ["checkout", "Checkout", "Checkout lead"],
  ["inventory", "Inventory", "Stock lead"],
  ["support", "Customer care", "Support lead"],
  ["finance", "Finance", "Finance lead"],
  ["security", "Security", "Security lead"],
  ["supervision", "Operations", "Operations director"],
  ["research", "Catalogue", "Catalogue lead"],
  ["listing", "Merchandising", "Merchandising lead"],
  ["payments", "Payments", "Payments lead"],
  ["purchasing", "Purchasing", "Fulfilment lead"],
  ["delivery", "Logistics", "Logistics lead"],
  ["performance", "Engineering", "Reliability lead"],
  ["reminders", "Retention", "Retention lead"],
  ["quality", "Quality assurance", "QA lead"],
  ["reporting", "Reporting", "Reporting lead"],
  ["communications", "Customer communication", "Customer Communication Manager"],
  ["founder", "Executive communications", "Founder Personal Assistant"],
  ["speed", "Site speed", "Performance & Speed Manager"],
  ["activation", "Product verification and sales activation", "Sales activation lead"],
].map(([id, department, lead], index) => ({
  id, department, lead,
  backup: "Operations director",
  specialists: index ? ["Independent verification"] : ["Official sources", "Variant matching", "Independent verification"],
  open: index < 2 ? 1 : 0,
  overdue: index === 1 ? 1 : 0,
  verified24h: index === 2 ? 1 : 0,
  opened24h: index < 3 ? 1 : 0, reopened24h: 0, attempts: index ? 0 : 3,
  priority: index ? null : { owner: lead, brand: "Motion Supply", reason: "Verify official MRP" },
  heartbeat: index === 3 || index >= 5 ? null : now,
  status: ["Needs review", "Needs review", "Active", "Not configured", "Active", "No recent signal"][index] || "Waiting",
  lastWork: index === 3 || index >= 5 ? null : now,
  action: index ? "Review latest checks" : "Collect official price evidence",
}));
const cases = [
  { id: "mrp:b1", brand: "Motion Supply", connection: "b1", tool: "importer", state: "evidence",
    reason: "Verified MRP missing", action: "Review six missing variant prices before contacting the supplier.",
    observedAt: now, lastAttempt: now, nextTry: new Date(Date.now() + 60000).toISOString(),
    impact: 6, dueAt: new Date(Date.now() + 86400000).toISOString() },
  { id: "quality", tool: "quality", state: "working", reason: "Size selector needs review",
    dueAt: new Date(Date.now() - 3600000).toISOString(), escalated: true, impact: 1 },
  { id: "stock", brand: "Field Studio", tool: "inventory", state: "resolved", verifiedAt: now,
    reason: "Inventory checks resumed", impact: 12 },
].map((item, i) => ({
  department: heads[i].department, owner: i === 1 ? heads[i].backup : heads[i].lead,
  backup: heads[i].backup, lead: heads[i].lead, specialists: heads[i].specialists,
  openedAt: new Date(Date.now() - 172800000).toISOString(), lastSeen: now,
  attempts: 1, checks: 2, reopens: 0, ...item,
}));
const dispatch = { asOf: now, heads, cases, open: 2, overdue: 1, verified24h: 1, reopened24h: 0 };
const cursor = "621100000000000000000002";
const messages = [
  { id: "621100000000000000000003", at: now, severity: "urgent", title: "Shipment needs attention",
    body: "A tracking update is overdue.", path: "/admin/manual-fulfilment", read: false, delivery: "inbox" },
  { id: cursor, at: now, severity: "info", title: "Morning report", body: "Four orders received.",
    path: "//example.org/invalid", read: true, delivery: "inbox" },
  { id: "621100000000000000000001", at: now, severity: "recovered", title: "Inventory restored",
    body: "Stock updates resumed.", path: "/admin/automatic-brand-importer?source=621100000000000000000001", read: false, delivery: "sent" },
];
const email = { emailEnabled: false, urgentOnly: true, emailAvailable: true };
const inboxWrites = [];
const writes = [];
const receipts = [];
const downloads = [];
let invalidExport = false;
let unavailable = false,
  reviews = 0;
const clientErrors = [];
try {
  await server.listen();
  browser = await engine.launch({
    executablePath:
      (engine === webkit ? process.env.GYMDROBE_WEBKIT_PATH : process.env.GYMDROBE_CHROMIUM_PATH) ||
      undefined,
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1060 }, serviceWorkers: "block" });
  page.setDefaultTimeout(12000);
  page.on("pageerror", (error) => clientErrors.push(error.message));
  await page.addInitScript(() => localStorage.setItem("gymdrobe-auth-token", "demo-admin"));
  const switches = { automation: true, catalogue: true, drafts: true, outreach: true };
  let controlRevision = 0;
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== root) return route.abort();
    if (!url.pathname.startsWith("/api/")) return route.continue();
    const send = (obj) => route.fulfill({ json: { success: true, ...obj } });
    if (url.pathname === "/api/auth/me")
      return send({ user: { id: "demo", role: "admin", name: "Test Admin" } });
    const path = url.pathname.replace(/^\/api\/admin\//, "");
    if (path === "catalogue-review") {
      reviews++;
      return send({
        scanned: 50,
        examples: 14,
        issues: [
          {
            name: "Loose Joggers",
            brand: "Test Brand",
            connection: "b1",
            reason: "Check category",
            suggestion: "Joggers",
          },
        ],
      });
    }
    if (!/^(operations|purchasing)/.test(path)) return send({ products: [], orders: [], brands: [] });
    assert.equal(req.headers().authorization, "Bearer demo-admin");
    if (path === "operations/automation") {
      if (req.method() === "PUT") {
        const {field, value, revision} = req.postDataJSON();
        assert.equal(revision, controlRevision++);
        switches[field] = value;
      }
      return send({ settings:switches, revision:controlRevision, locked:0, live:false,
        policies:0, spendingPaused:false, brands:[{id:"b1",name:"Motion Supply",state:switches.automation ? "scanning" : "Manual",lastRead:now}] });
    }
    if (path === "operations/founder/read" || path === "operations/founder/settings") {
      assert.equal(req.method(), "POST");
      const body = req.postDataJSON();
      inboxWrites.push(body);
      if (path.endsWith("/read")) {
        messages.forEach((message) => { if (body.all || body.id === message.id) message.read = true; });
      } else Object.assign(email, body);
      return send({ settings: email });
    }
    if (path === "operations/founder") {
      assert.equal(req.method(), "GET");
      const older = url.searchParams.get("before");
      if (older) assert.equal(older, cursor);
      return send({
        messages: older ? messages.slice(2) : messages.slice(0, 2), health: {lastSuccess: now},
        settings: email, nextBefore: older ? null : cursor, unread: messages.filter((item) => !item.read).length,
      });
    }
    if (path === "operations/performance") return send({
      status: "degraded", lastCheckAt: now, asOf: now,
      checks: [
        { name: "home", label: "Home", intervalMinutes: 1, checkedAt: now, ms: 480, status: "ok", uptimePct: 99.9 },
        { name: "search", label: "Search", intervalMinutes: 5, checkedAt: now, ms: 520, status: "slow", uptimePct: 100 },
      ],
      field: [{ device: "mobile", metric: "CLS", p75: 0.03, samples: 8, target: 0.1 },
        { device: "mobile", metric: "Batch", p75: 870, samples: 23, target: null }],
      apis: [{ name: "Search", p50: 210, p75: 610, p95: 970, samples: 12, target: 400 }],
      checkoutPriority: { state: "protecting", reason: "latency", quotesInFlight: 0,
        activeReaders: 1, optionalLimit: 0, deferred: 3 },
      diagnostics: [{name:"Database · Cards", p75: 48, samples: 13}],
      releases: [{release:"aaaaaaaaaaaa",apis:[{ name:"Catalogue", p75: 211, samples: 13, target:800 }]}],
      errors: [{ name:"Search", client:1,server:0,timeout:2,closed:0 }],
    });
    if (req.method() !== "GET") {
      const body = req.postDataJSON();
      if (path === "operations/ledger/1/expenses") {
        receipts.push(body);
        return send({});
      }
      writes.push([path, body]);
      if (path === "purchasing/pause") purchase.paused = body.paused;
      else if (path === "purchasing/b1/test") brand.testedAt = new Date().toISOString();
      else if (path === "purchasing/b1") Object.assign(brand, body, {
        testedAt: null, preference: body.enabled ? "automatic" : "manual", generation: brand.generation + 1,
      });
      else if (path === "purchasing/b1/preference") Object.assign(brand, body, { generation: brand.generation + 1 });
      else throw Error("Unexpected write");
      return send({ message: "Request confirmed." });
    }
    if (path === "purchasing") return send(purchase);
    if (path === "operations/recovery") {
      const held = { restricted: 6, withStock: 4, soldOut: 1, unknown: 1 };
      const stats = {
        ...held, recovered24h: 2, paused24h: 1, missingMRP: 6,
        reasons: [{ ...held, code: "mrp", label: "Verified MRP missing" }],
      };
      return send({ stale: false, snapshot: {
        checkedAt: now, totals: stats, brandCount: 2,
        brands: [
          { ...stats, name: "Motion Supply", connection: "b1", connected: true, lastStockSync: now },
          { name: "Field Studio", connection: "b2", connected: true, restricted: 0, reasons: [],
            recovered24h: 0, paused24h: 0, missingMRP: 0 },
        ],
      } });
    }
    if (path === "operations/supervisor") return send({
      stale: false,
      quality: {
        checkedAt: now, checked: 20, eligible: 17, held: 2, defects: 1,
        examples: [{ productId: "123", name: "Test leggings", reason: "Size missing" }],
      },
      responses: { requests: 68, meanResponseMs: 107, slowResponses: 1, serverErrors: 0 },
      recent: [{
        checkedAt: now, elapsedMs: 47, requeued: 1, cleared: ["Technical maintenance"],
        issues: [
          { code: "uncertain", count: 1, since: now, owner: "Purchasing",
            tool: "purchasing", message: "Unconfirmed purchases. Check supplier records before reordering." },
          { code: "payments", count: 1, since: now, owner: "Payments",
            tool: "health", message: "Check payment authentication." },
          { code: "quality", count: 1, since: now, owner: "Checkout quality",
            tool: "health", message: "Inspect the latest checkout sample." },
        ],
      }],
    });
    if (path === "operations/ledger/1/history") return send({ revisions: [] });
    if (path === "operations/ledger")
      return send({
        entries: [
          {
            orderId: "1",
            canConfirmExpenses: true,
            evidenceVersion: "abc123",
            orderNumber: "GD-721",
            status: "Confirmed",
            createdAt: now,
            ...finance,
            reasons: ["Check expenses."],
          },
        ],
      });
    if (path === "operations/daily")
      return send({
        reports: [{ day: "2026-12-12", counts, finance, recordedAt: now }],
        latestBriefing: { day: "2026-12-13", counts, finance, recordedAt: now, until: now,
          priorities: ["Check invoices."], topProduct: { name: "Basic tank", units: 2 } },
      });
    if (path === "operations/export") {
      const format = url.searchParams.get("format");
      downloads.push([url.searchParams.get("period"), format]);
      assert.equal(req.url().includes("demo-admin"), false);
      return route.fulfill({
        contentType: invalidExport ? "text/html" : format === "pdf" ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        body: "Controlled report fixture",
      });
    }
    if (unavailable) return route.fulfill({ status: 503, json: { success: false } });
    const period = url.searchParams.get("period");
    return send({
      asOf: now,
      since: now,
      period,
      dispatch: period === "year" ? null : period === "week"
        ? { ...dispatch, asOf: new Date(Date.now() - 3600000).toISOString() } : dispatch,
      roles,
      counts: { ...counts, orders: period === "today" ? 4 : period === "year" ? 42 : 7 },
      finance,
      topBrand: { name: "Field Studio", units: 4 },
      lossProduct: { name: "Test tank", orders: 1 },
      priorities: ["Reconcile payments."],
      comparison: { counts: { orders: 3, delivered: 2 }, finance: { received: 230000, realizedContribution: 12400 },
        since: now, until: now },
    });
  });
  await mkdir(output, { recursive: true });
  const capture = async (name, width) => {
    await page.setViewportSize({ width, height: width === 390 ? 840 : 1060 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    if (name !== "brand") await page.screenshot({
      path: output + "/operations-fixture-" + engine.name() + "-" + name + "-viewport.png",
    });
    await page.screenshot({
      path: output + "/operations-fixture-" + engine.name() + "-" + name + ".png",
      fullPage: true,
    });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      "page overflow",
    );
  };
  const click = (s) => page.getByText(s, { exact: true }).first().click();
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(root + "/admin/operations", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Automation health" }).waitFor();
  const controls = page.locator(".store-control");
  await controls.locator("summary").click();
  const drafts = controls.getByRole("switch", {name:"Private imports"});
  await drafts.click();
  await controls.locator('button[role="switch"][aria-checked="false"]').first().waitFor();
  page.once("dialog", d => d.accept());
  await button("Switch to manual mode").click();
  await button("Resume store automation").waitFor();
  assert(!switches.automation);
  assert(await drafts.isDisabled());
  await page.setViewportSize({width:390,height:844});
  await controls.screenshot({path:output+"/manual-"+engine.name()+".png"});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  page.once("dialog", d => d.accept());
  await button("Resume store automation").click();
  await button("Switch to manual mode").waitFor();
  assert.equal(await drafts.getAttribute("aria-checked"),"false");
  assert.equal(controlRevision,3);
  await page.setViewportSize({width:1440,height:1060});
  await controls.screenshot({path:output+"/controls-"+engine.name()+".png"});
  await controls.locator("summary").click();
  await page.getByText(/Live spending off/).waitFor();
  await page.getByText("Review purchasing →", { exact: true }).waitFor();
  const sourceLink = page.getByRole("link", { name: "Review MRP source for Motion Supply →" });
  await sourceLink.waitFor();
  assert.equal(await sourceLink.getAttribute("href"), "/admin/automatic-brand-importer?source=b1");
  await page.getByLabel("Review a brand").selectOption("b2");
  assert.equal(await sourceLink.count(), 0);
  await page.getByLabel("Review a brand").selectOption("b1");
  await page.getByText("6 missing verified MRP.", { exact: false }).waitFor();
  await click("Catalogue speed and check history");
  await page.getByText("No longer flagged · Technical maintenance").waitFor();
  await page.getByText("107", { exact: true }).waitFor();
  await click("Catalogue speed and check history");
  assert.equal(await page.locator("#ops-quality a").getAttribute("href"), "/product/123");
  await page.getByText("Size missing", { exact: true }).waitFor();
  assert.equal(await page.locator(".ops-shortcuts a").last().getAttribute("href"), "/admin/automatic-brand-importer");
  await page.getByText("Active roles · 6 of 11", { exact: true }).waitFor();
  assert.equal(await page.getByText("Check Razorpay →", { exact: true }).getAttribute("href"), "/admin#payment-health");
  assert.equal(await page.getByText("Check examples ↓", { exact: true }).getAttribute("href"), "#ops-quality");
  await page.getByText("Previous · ₹2,300", { exact: true }).waitFor();
  await page.locator(".ops-roles summary", { hasText: "Checkout quality" }).click();
  await page.locator(".ops-roles details[open]").getByText("Review checkout readiness.").waitFor();
  await page.locator(".ops-roles summary", { hasText: "Checkout quality" }).click();
  const panel = page.locator("#ops-departments");
  const teamView = (name) => panel.getByRole("button", { name, exact: true }).click();
  const filter = panel.getByLabel("Filter by department");
  const capturePanel = async (name, width) => {
    await page.setViewportSize({ width, height: 2150 });
    await panel.evaluate((node) => node.scrollIntoView({ behavior: "instant", block: "center" }));
    await panel.screenshot({ path: output + "/ops-" + engine.name() + "-" + name + ".png" });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  };
  await page.locator('.ops-shortcuts a[href="#ops-departments"]').click();
  await panel.getByText("Waiting for official MRP evidence").click();
  await panel.getByText(/Last observation ·/).waitFor();
  await panel.getByText(/Last recovery check ·/).waitFor();
  await panel.getByText(/Next checkout retry eligible ·/).waitFor();
  assert.equal(await panel.getByRole("link", { name: "Review missing MRPs" }).getAttribute("href"),
    "/admin/automatic-brand-importer?source=b1&missingEvidence=1");
  await panel.getByText("Escalated").waitFor();
  await capturePanel("cases-desktop", 1440);
  await capturePanel("cases-mobile", 390);
  await filter.selectOption({ label: "Pricing and MRP" });
  assert.equal(await panel.locator("summary").count(), 1);
  await teamView("Resolved");
  await panel.getByText("No resolved cases in this report.").waitFor();
  await filter.selectOption("");
  await panel.getByText("Inventory checks resumed").waitFor();
  assert.equal(await panel.locator(".ops-assigned a").count(), 0);
  await teamView("Teams");
  assert.equal(await panel.locator("summary").count(), 5);
  await panel.getByText("Not configured").waitFor();
  await panel.locator("summary", { hasText: "Pricing lead" }).click();
  await panel.getByText(/Official sources, Variant matching/).waitFor();
  await panel.getByText(/Motion Supply · Verify official MRP/).waitFor();
  await panel.locator(".ops-assigned[open]").getByLabel("Team activity").getByText("3", {exact:true}).waitFor();
  await capturePanel("teams-desktop", 1440);
  await capturePanel("teams-mobile", 390);
  await panel.getByText(/Show more/).click();
  await panel.getByText(/Show more/).click();
  assert.equal(await panel.locator("summary").count(), 20);
  await panel.getByText("No recent signal", { exact: true }).waitFor();
  for (const head of heads) {
    await filter.selectOption({ label: head.department });
    assert.equal(await panel.locator("summary").count(), 1);
    await panel.locator("summary").getByText(head.lead, { exact: true }).waitFor();
  }
  await filter.selectOption("");
  await teamView("Open");
  await page.setViewportSize({ width: 390, height: 840 });
  await capture("desktop", 1440);
  await capture("mobile", 390);
  assert.equal(reviews, 0);
  const inbox = page.locator("#ops-founder");
  const speed = page.locator("#ops-speed");
  await inbox.getByText("2 unread", { exact: true }).waitFor();
  await click("Messages and email settings");
  await click("Speed and availability");
  await speed.getByText("Review Search", { exact: true }).waitFor();
  await speed.getByText("Over target", { exact: true }).waitFor();
  await speed.getByText("Giving checkout priority · slow checkout", { exact: true }).waitFor();
  await speed.getByText("Median 210 ms · p95 970 ms", { exact: true }).waitFor();
  await speed.getByText("0.03", { exact: true }).waitFor();
  await speed.getByText("870 ms", {exact:true}).waitFor();
  await speed.getByText(/2 timeouts/).waitFor();
  await speed.getByText("Server timings and releases").click();
  await speed.getByText("48 ms", {exact:true}).waitFor();
  await speed.getByText("API release aaaaaaaaaaaa").waitFor();
  await speed.getByText("99.9% passed", { exact: true }).waitFor();
  assert.deepEqual(await inbox.locator("a").evaluateAll(links => links.map(a => a.getAttribute("href"))),
    ["/notifications", "/admin/manual-fulfilment"]);
  const preference = inbox.getByLabel("Founder email updates");
  assert.equal(await preference.inputValue(), "off");
  assert.deepEqual(inboxWrites, []);
  for (const width of [390, 1366]) {
    await page.setViewportSize({width, height: width < 500 ? 3100 : 2100});
    await page.locator(".ops-updates").evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.locator(".ops-updates").screenshot({ path: output + "/updates-" + engine.name() + "-" + width + ".png" });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
  await page.setViewportSize({ width: 390, height: 840 });
  await button("Mark as read").click();
  await inbox.getByText("1 unread", { exact: true }).waitFor();
  await button("Older messages").click();
  await inbox.getByRole("heading", {name: "Inventory restored"}).waitFor();
  assert.equal(await inbox.getByRole("link", { name: /Open brand/ }).getAttribute("href"), messages[2].path);
  await button("Mark all as read").click();
  await inbox.getByText("0 unread", { exact: true }).waitFor();
  await button("Newer messages").click();
  await inbox.getByRole("heading", {name: "Morning report"}).waitFor();
  await preference.selectOption("urgent");
  assert.equal(inboxWrites.length, 2);
  await button("Save email preference").click();
  await inbox.getByText("Email preference saved.", {exact:true}).waitFor();
  await inbox.getByRole("heading", {name: "Morning report"}).waitFor();
  assert.equal(await preference.inputValue(), "urgent");
  assert.deepEqual(inboxWrites, [{id: messages[0].id}, {all: true}, {emailEnabled: true, urgentOnly: true}]);
  await click("Messages and email settings");
  await click("Speed and availability");
  await click("Catalogue review and suggestions");
  await page.getByText("Suggestion · Joggers").waitFor();
  assert.equal(reviews, 1);
  assert.equal(
    await page.locator(".ops-suggestions a").getAttribute("href"),
    "/admin/automatic-brand-importer?source=b1",
  );
  await click("Catalogue review and suggestions");
  await click("This year");
  await panel.getByText(/Case assignments unavailable/).waitFor();
  await page.locator(".ops-strip dd", { hasText: "42" }).first().waitFor();
  await page.getByText("Field Studio · 4", { exact: true }).waitFor();
  await page.getByText(/Test tank · 1 single-product/).waitFor();
  await page.locator('.ops-shortcuts a[href="#ops-business"]').click();
  await page.waitForFunction(() => {
    const y = document.getElementById("ops-business").getBoundingClientRect().top;
    return y >= 0 && y < window.innerHeight;
  });
  await click("Compare with the previous period");
  const realized = page.locator(".ops-comparison tr", { hasText: "Realized contribution" });
  assert.deepEqual(await realized.locator("td").allTextContents(), ["Unconfirmed", "₹124"]);
  await click("Compare with the previous period");
  const getFile = async (group, label, name) => {
    const file = page.waitForEvent("download");
    await page.getByRole("group", { name: group }).getByRole("button", { name: label }).click();
    assert.equal((await file).suggestedFilename(), name);
  };
  await getFile("Download report", "Excel", "GymDrobe-year.xlsx");
  invalidExport = true;
  await button("PDF").click();
  await page.getByText(/Download failed/).waitFor();
  invalidExport = false;
  await click("This week");
  await panel.getByText(/Updates overdue/).waitFor();
  await page.locator(".ops-strip dd", { hasText: "7" }).first().waitFor();
  await click("Order ledger · latest 25");
  await page.locator(".ops-entry summary", { hasText: "GD-721" }).click();
  await page.getByText("Check expenses.").waitFor();
  await click("Recent order history");
  await page.getByText("No recorded history yet.").waitFor();
  await click("Confirm order costs");
  for (const [key, value] of Object.entries({
    reference: "FEE-INV-1",
    gatewayPaise: "10.20",
    taxPaise: "22.99",
    returnShippingPaise: "0",
    otherPaise: "19",
    reimbursementPaise: "0",
  }))
    await page.locator('[name="' + key + '"]').fill(value);
  page.once("dialog", (dialog) => dialog.dismiss());
  await button("Review receipt").click();
  assert.equal(receipts.length, 0);
  page.once("dialog", (dialog) => dialog.accept());
  await button("Review receipt").click();
  await page.getByText(/Costs recorded for GD-721/).waitFor();
  assert.deepEqual(receipts, [
    {
      reference: "FEE-INV-1",
      evidenceVersion: "abc123",
      gatewayPaise: 1020,
      taxPaise: 2299,
      returnShippingPaise: 0,
      otherPaise: 1900,
      reimbursementPaise: 0,
    },
  ]);
  await click("Daily reports");
  await page.getByText(/2026-12-12/).waitFor();
  await page.getByText(/9 pm IST briefing · 2026-12-13/).click();
  await page.getByText("Check invoices.", { exact: true }).waitFor();
  await page.getByText("Verified fixes", { exact: true }).first().waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await getFile("Download briefing", "PDF", "GymDrobe-briefing.pdf");
  assert.deepEqual(downloads, [["year", "xlsx"], ["year", "pdf"], ["briefing", "pdf"]]);
  await click("Supplier connections and spending limits");
  await page.getByLabel("Connected brand").selectOption("b2");
  assert.ok(await button("Test connection").isDisabled());
  await page.getByLabel("Connected brand").selectOption("b1");
  assert.ok(await page.locator(".ops-approval input").isDisabled());
  const purchasingChoice = page.getByRole("combobox", { name: "Purchasing preference", exact: true });
  assert.equal(await purchasingChoice.inputValue(), "manual");
  assert.equal(await purchasingChoice.locator("option:disabled").count(), 2);
  assert.equal(writes.length, 0);
  purchase.liveEnabled = true;
  await page.goto(root + "/admin/operations?brand=b1", { waitUntil: "domcontentloaded" });
  await button("Test connection").click();
  const enable = button("Enable automatic purchasing for Motion Supply");
  const approval = page.locator(".ops-approval input");
  await page.locator(".ops-approval input:enabled").waitFor();
  assert.ok(await enable.isDisabled());
  const enter = (key, text) => page.locator('[name="' + key + '"]').fill(text);
  await enter("perOrderPaise", "1500.29");
  await enter("dailyPaise", "999");
  await enter("minContributionPaise", "17.19");
  await enter("maxShippingPaise", "70");
  await enter("expensesPaise", "20");
  await approval.check();
  await enable.click();
  await page.getByText(/daily limit must cover/).waitFor();
  await enter("dailyPaise", "2000");
  assert.ok(await enable.isDisabled());
  await approval.check();
  await enable.click();
  await button("Disable for Motion Supply").waitFor();
  assert.deepEqual(writes[1], [
    "purchasing/b1",
    {
      enabled: true,
      approved: true,
      perOrderPaise: 150029,
      dailyPaise: 200000,
      minContributionPaise: 1719,
      maxShippingPaise: 7000,
      expensesPaise: 2000,
    },
  ]);
  assert.equal(await purchasingChoice.inputValue(), "automatic");
  await purchasingChoice.selectOption("wait");
  await enter("minutes", "15");
  await Promise.all([
    page.waitForResponse(r => r.url().endsWith("/api/admin/purchasing") && r.ok()),
    button("Save purchasing preference").click(),
  ]);
  assert.deepEqual(writes.at(-1), ["purchasing/b1/preference", { preference: "wait", waitMinutes: 15, generation: 1 }]);
  await purchasingChoice.selectOption("manual");
  await Promise.all([
    page.waitForResponse(r => r.url().endsWith("/api/admin/purchasing") && r.ok()),
    button("Save purchasing preference").click(),
  ]);
  assert.deepEqual(writes.at(-1), ["purchasing/b1/preference", { preference: "manual", waitMinutes: 0, generation: 2 }]);
  await click("View purchasing issues (1)");
  await page.getByText(/Do not repurchase/).waitFor();
  await capture("brand", 390);
  unavailable = true;
  await button("Refresh operations").click();
  await page.getByText(/Couldn’t load business overview/).waitFor();
  await button("Pause automatic purchasing").click();
  await button("Lift global pause").waitFor();
  assert.equal(purchase.paused, true);
  page.once("dialog", (dialog) => dialog.dismiss());
  await button("Lift global pause").click();
  assert.equal(writes.length, 5);
  await button("Disable for Motion Supply").click();
  await page.getByText("Policy off").waitFor();
  assert.deepEqual(writes.at(-1), ["purchasing/b1", { enabled: false }]);
  assert.deepEqual(clientErrors, []);
  console.log(
    "PASS",
    engine.name(),
    "founder inbox, channel preference, speed and availability, department cases/heads, evidence link, late or absent assignments, mobile/desktop reports, comparisons, 9 pm briefing, Excel/PDF downloads, checkout sample, role signals, catalogue review on demand, receipts, approval, spending limits, independent stop, no writes on navigation",
  );
} finally {
  await browser?.close();
  await server.close();
}
