import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, CheckCheck, MailOpen, Trash2 } from "lucide-react";
import { useInboxActor } from "./InboxInvitation.jsx";
import { inbox, invalidate, startGuest, safeDestination } from "../services/inbox.js";
import { browserReady, connectBrowser, disconnectBrowser, subscription } from "../services/browserAlerts.js";
import { copy, locale } from "../services/inboxCopy.js";
import ShoppingReminder from "./ShoppingReminder.jsx";
import "./Inbox.css";

const essentials = ["orders", "payments", "delivery", "returns"];
const shopping = ["stock", "offers", "cart"];
const hours = Array.from({ length: 24 }, (_, i) => i);
const clock = hour => String(hour).padStart(2, "0") + ":00";
const keyFor = watch => JSON.stringify([watch.topic, watch.productId, watch.colour || "", watch.size || ""]);

function Preferences({ saved, changes, set, t, busy, run, actor, founder }) {
  const values = { ...saved, ...changes };
  const option = key => <label key={key} className="inbox-topic">
    <input type="checkbox" checked={!!values[key]} onChange={e => set({ ...changes, [key]: e.target.checked })}/>
    <span>{t[key]}</span>
  </label>;
  const hour = (key, label) => <label>{label}
    <select value={values[key]} onChange={e => set({ ...changes, [key]: Number(e.target.value) })}>
      {hours.map(h => <option value={h} key={h}>{clock(h)}</option>)}
    </select>
  </label>;
  return <fieldset className="inbox-panel" disabled={busy}>
    <legend>{t.settings}</legend>
    {actor.startsWith("gco_") && <p>{t.who}</p>}
    <label className="inbox-language">{t.language}
      <select value={values.language || "en"} onChange={e => set({ ...changes, language: e.target.value })}>
        <option value="en">English</option><option value="hi">हिन्दी</option><option value="ml">മലയാളം</option>
      </select>
    </label>
    <div className="inbox-options">{essentials.map(option)}</div>
    {founder && <div className="inbox-options">{option("founder")}</div>}
    <h3>{t.opt}</h3>
    <div className="inbox-options">{shopping.map(option)}</div>
    <p>{t.pick}</p>
    <h3>{t.quiet}</h3>
    <div className="inbox-options">{hour("quietStart", t.start)}{hour("quietEnd", t.end)}</div>
    <p>{t.equal}</p>
    <button type="button" className="inbox-primary" disabled={!Object.keys(changes).length && !!saved.decided}
      onClick={() => run(async () => {
        await inbox(actor, "/preferences", "PATCH", Object.keys(changes).length ? changes : { decided: true });
        set({});
      }, t.saved)}>{t.save}</button>
  </fieldset>;
}

function WebPush({ actor, data, busy, run, t }) {
  const { channels, preferences } = data;
  const ready = browserReady(channels);
  const denied = ready && Notification.permission === "denied";
  const [subscribed, setSubscribed] = useState(false);
  useEffect(() => {
    let live = true;
    if (ready) subscription().then(sub => { if (live) setSubscribed(!!sub); }).catch(() => {});
    return () => { live = false; };
  }, [ready, data]);
  const hasTopic = (channels.founder && preferences.founder) || [...essentials, ...shopping].some(key => preferences[key]);
  return <section className="inbox-panel">
    <h3>{t.push}</h3>
    <p>{!ready ? t.unavailable : denied ? t.blocked : t.note}</p>
    <div className="inbox-actions">
      {ready && !denied && hasTopic && <button type="button" disabled={busy}
        onClick={() => run(() => connectBrowser(actor, channels, preferences.push))}>{t.on}</button>}
      {ready && subscribed && preferences.push && <button type="button" disabled={busy}
        onClick={() => run(() => disconnectBrowser(actor))}>{t.device}</button>}
      {preferences.push && <button type="button" disabled={busy}
        onClick={() => run(async () => {
          await inbox(actor, "/preferences", "PATCH", { push: false });
          if (ready && subscribed) await disconnectBrowser(actor).catch(() => {});
        })}>{t.off}</button>}
    </div>
  </section>;
}

function Targets({ data, actor, candidates, products, busy, run, t }) {
  const enabled = new Set((data.watches || []).map(keyFor));
  const options = new Map();
  for (const w of [...candidates, ...(data.watches || [])]) {
    if (/^[a-f0-9]{24}$/i.test(w.productId) && (data.preferences[w.topic] || enabled.has(keyFor(w)))) options.set(keyFor(w), w);
  }
  if (!options.size) return null;
  return <section className="inbox-panel">
    <h3>{t.targets}</h3>
    {Array.from(options, ([key, w]) => {
      const active = enabled.has(key);
      const product = products.find(p => String(p.id || p._id) === w.productId);
      const target = { topic: w.topic, productId: w.productId, colour: w.colour || "", size: w.size || "" };
      return <div className="inbox-watch" key={key}>
        <Link to={"/product/" + w.productId}>{[product?.name || w.name || t.open, w.colour, w.size, w.topic === "offers" ? t.price : t.restock].filter(Boolean).join(" · ")}</Link>
        <button type="button" disabled={busy} onClick={() => run(() => inbox(actor, "/watch", "POST", { ...target, enabled: !active }))}>{active ? t.stop : t.watch}</button>
      </div>;
    })}
  </section>;
}

function Messages({ actor, candidates, products }) {
  const [data, setData] = useState(null);
  const [busy, lock] = useState(false);
  const [changes, set] = useState({});
  const [error, fail] = useState(false);
  const [note, notify] = useState("");
  const [reload, refresh] = useState(0);
  const sequence = useRef(0);
  const language = changes.language || data?.preferences?.language || locale();
  const t = copy(language);
  const valid = value => {
    if (!value?.preferences || !Array.isArray(value.items)) throw Error("Inbox unavailable");
    return value;
  };

  useEffect(() => {
    if (!actor) return;
    const load = async () => {
      const version = ++sequence.current;
      try {
        const value = valid(await inbox(actor));
        if (sequence.current === version) { setData(value); fail(false); }
      } catch { if (sequence.current === version) fail(true); }
    };
    load();
    return () => { sequence.current++; };
  }, [actor, reload]);

  async function run(action, confirmation = t.changed) {
    if (busy) return;
    const version = ++sequence.current;
    lock(true); notify(""); fail(false);
    try {
      await action();
      invalidate(actor);
      const value = valid(await inbox(actor));
      if (version === sequence.current) { setData(value); notify(confirmation); }
    } catch { if (version === sequence.current) fail(true); }
    finally { lock(false); }
  }

  async function more() {
    if (busy || !data?.next) return;
    const version = ++sequence.current;
    lock(true); fail(false);
    try {
      const page = valid(await inbox(actor, "?before=" + encodeURIComponent(data.next)));
      if (version === sequence.current) setData({ ...data, next: page.next,
        items: [...new Map([...data.items, ...page.items].map(i => [i.id, i])).values()] });
    } catch { if (version === sequence.current) fail(true); }
    finally { lock(false); }
  }

  return <div className="gd-inbox" lang={language}>
    <div className="inbox-heading">
      <h1><Bell size={24} aria-hidden="true"/>{t.title}</h1>
      {actor && <button type="button" disabled={busy} onClick={() => { notify(""); refresh(n => n + 1); }}>{error ? t.back : "↻ " + t.inbox}</button>}
    </div>
    {error && <p role="alert">{t.failed}</p>}
    {!!note && <p role="status">{note}</p>}
    {actor === "" && <section className="inbox-panel">
      <p>{t.who}</p>
      <button type="button" disabled={busy} onClick={async () => {
        lock(true);
        try { await startGuest(); } catch { fail(true); } finally { lock(false); }
      }}>{t.welcome}</button>
    </section>}
    {!!actor && !data && !error && <p role="status">{t.inbox}…</p>}
    {data && <>
      <section className="inbox-panel" aria-label={t.inbox}>
        <div className="inbox-heading">
          <h2>{t.inbox} · {data.unread || 0} {t.unread}</h2>
          {data.unread > 0 && <button type="button" disabled={busy}
            onClick={() => run(() => inbox(actor, "/read", "POST", { all: true }))}><CheckCheck size={16} aria-hidden="true"/>{t.all}</button>}
        </div>
        {!data.items.length && <p>{t.empty}</p>}
        {data.items.map(item => <article key={item.id} className={"inbox-message" + (!item.read ? " is-unread" : "")}>
          <h3>{item.title}</h3>
          <p>{item.body}</p>
          <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString(language + "-IN")}</time>
          <div className="inbox-actions">
            {safeDestination(item.url) !== "/notifications" &&
              <Link to={safeDestination(item.url)}>{t.open}</Link>}
            {!item.read && <button type="button" disabled={busy} onClick={() => run(() => inbox(actor, "/read", "POST", { id: item.id }))}>
              <MailOpen size={16} aria-hidden="true"/>{t.read}</button>}
            <button type="button" disabled={busy} onClick={() => run(() => inbox(actor, "/" + encodeURIComponent(item.id), "DELETE"))}>
              <Trash2 size={16} aria-hidden="true"/>{t.remove}</button>
          </div>
        </article>)}
        {data.next && <button type="button" onClick={more} disabled={busy}>{t.more}</button>}
      </section>
      <Preferences founder={data.channels?.founder} saved={data.preferences} changes={changes} set={set} t={t} busy={busy} run={run} actor={actor}/>
      <Targets {...{ actor, data, candidates, products, busy, run, t }}/>
      <WebPush {...{ actor, data, busy, run, t }}/>
      {(error || note) && <p aria-hidden="true">{error ? t.failed : note}</p>}
    </>}
    <details className="inbox-panel">
      <summary>{t.reminder}</summary>
      <p>{t.separate}</p>
      <ShoppingReminder manage/>
    </details>
  </div>;
}

export default function CustomerInbox({ products, alerts, watches }) {
  const actor = useInboxActor();
  // Remount on identity change, without using a bearer token as a React key.
  const [session, changeSession] = useState({ actor, revision: 0 });
  if (actor !== session.actor) {
    changeSession({ actor, revision: session.revision + 1 });
    return null;
  }
  const candidates = [
    ...alerts.map(a => ({ productId: a.id, colour: a.color, size: a.size, topic: "stock", name: a.name })),
    ...watches.flatMap(w => ["offers", "stock"].map(topic => ({ productId: String(w.id), topic }))),
  ];
  return <Messages key={session.revision} actor={actor} candidates={candidates} products={products}/>;
}
