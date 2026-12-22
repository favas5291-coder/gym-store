import { useEffect, useState } from "react";
import { brandLogoUrl } from "../services/productApi.js";
import { requestPromotions } from "../services/adminApi.js";
import { campaignBody, changeBrand, createCopy, placements, previewMedia, sharedSlots } from "../utils/brandPromotions.js";

const kinds = {
  "featured-brand": "Featured brand", "homepage-takeover": "Homepage takeover",
  "brand-of-week": "Brand of the week", "sponsored-brand": "Sponsored brand",
  "brand-launch": "New brand", "exclusive": "Exclusive collection", "product-launch": "Product launch",
  "seasonal": "Seasonal event", "category-sponsorship": "Category sponsorship",
  "flash-sale": "Flash sale", "new-arrivals": "New arrivals", "bestsellers": "Bestsellers",
  "creator": "Creator collection", "clearance": "Clearance", "editorial": "Editorial",
  "awareness": "Brand awareness",
};
const paidKinds = new Set(["sponsored-brand", "category-sponsorship"]);
const move = (list, id) => list.includes(id) ? list.filter(value => value !== id) : [...list, id];
const productId = product => String(product._id || product.id);

function Preview({ form, product }) {
  const [mobile, setMobile] = useState(false);
  const visual = previewMedia(mobile && form.mobileImage) || previewMedia(form.image) || previewMedia(form.mobileImage) ||
    previewMedia(product?.image) || previewMedia(product?.images?.[0]);
  const logo = previewMedia(form.logo);
  const video = previewMedia(form.video);
  return <aside className="bp-preview">
    <div className="bp-actions">
      <strong>Creative preview</strong>
      <button type="button" aria-pressed={!mobile} onClick={() => setMobile(false)}>Desktop</button>
      <button type="button" aria-pressed={mobile} onClick={() => setMobile(true)}>Mobile</button>
    </div>
    <div className={"bp-banner" + (mobile ? " bp-phone" : "")}>
      <div>
        {form.sponsored && <small>Sponsored</small>}
        {logo && <img className="bp-logo" src={logo} alt="" referrerPolicy="no-referrer" />}
        <b>{form.brand || "Brand"}</b>
        <h3>{form.headline || "Campaign headline"}</h3>
        <p>{form.description}</p>
        <span>{form.cta || "Shop collection"} →</span>
      </div>
      {visual ? <img src={visual} alt="" referrerPolicy="no-referrer" /> :
        <div className="bp-fallback">Product artwork</div>}
    </div>
    {video && <video aria-label="Collection film" style={{ width: "100%" }} controls playsInline preload="none" poster={visual} src={video} muted />}
    <p>Opens the campaign collection. The storefront checks availability again when displayed.</p>
  </aside>;
}

function ProductPicker({ form, change, products, setQuery, query, productStatus }) {
  const selected = form.productIds;
  const [labels, setLabels] = useState({});
  useEffect(() => {
    setLabels(previous => {
      const next = { ...previous };
      for (const product of products) next[productId(product)] = product.name;
      return next;
    });
  }, [products]);
  return <div className="bp-wide">
    <label>Search eligible products
      <input type="search" value={query} maxLength={100} disabled={!form.brand.trim()}
        onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }}
        onChange={e => setQuery(e.target.value)} />
    </label>
    {selected.length ? <div className="bp-actions bp-tags">
      <strong>{selected.length} of 100 selected</strong>
      {selected.map(id => <button key={id} type="button"
        onClick={() => change({ productIds: move(selected, id) })}>{labels[id] || id} ×</button>)}
    </div> : <p>No selection means the server chooses eligible products for this brand and category.</p>}
    <p role="status">{productStatus}</p>
    <div className="bp-products">
      {products.map(product => {
        const id = productId(product);
        const checked = selected.includes(id);
        const image = previewMedia(product.image) || previewMedia(product.images?.[0]);
        return <label key={id} className="bp-choice">
          <input type="checkbox" checked={checked} disabled={!checked && selected.length >= 100}
            onChange={() => change({ productIds: move(selected, id) })}/>
          {image && <img src={image} alt="" width="38" height="48" loading="lazy" referrerPolicy="no-referrer" />}
          <span>{product.name}<small>{product.category}</small></span>
        </label>;
      })}
    </div>
  </div>;
}

async function imagePayload(file) {
  if (!file || !["image/jpeg", "image/webp", "image/png"].includes(file.type) || file.size > 700 * 1024) {
    throw Error("Choose a PNG, JPEG or WebP of at most 700 KB.");
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ base64: String(reader.result).split(",")[1] });
    reader.onerror = () => reject(Error("Could not read this image."));
    reader.readAsDataURL(file);
  });
}

export default function PromotionEditor({ token, initial, brands, campaigns, close, save, busy, alert }) {
  const [form, setForm] = useState(initial);
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState([]);
  const [productStatus, setProductStatus] = useState("");
  const [uploading, setUploading] = useState(false);
  const [issue, setIssue] = useState("");
  const [dirty, setDirty] = useState(false);
  const overlap = sharedSlots(form, campaigns);
  const change = patch => {
    setForm(previous => ({ ...previous, ...patch }));
    setDirty(true);
    setIssue("");
  };

  useEffect(() => {
    const controller = new AbortController();
    setProducts([]);
    if (!form.brand.trim()) { setProductStatus("Choose a brand first."); return; }
    setProductStatus("Checking availability…");
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ brand: form.brand.trim(), category: form.category.trim(), q: query.trim() });
      try {
        const { products } = await requestPromotions(token, "/products?" + params, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (!Array.isArray(products)) throw Error("The product list is incomplete.");
        setProducts(products);
        setProductStatus(products.length ? "" : "No eligible matches for this search.");
      } catch (error) {
        if (!controller.signal.aborted) setProductStatus(error.message);
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [token, form.brand, form.category, query]);

  async function upload(key, file) {
    if (!file) return;
    setUploading(true);
    setIssue("");
    try {
      const body = await imagePayload(file);
      const result = await requestPromotions(token, "/artwork", { method: "POST", body });
      if (!result.path) throw Error("No artwork link was returned.");
      change({ [key]: brandLogoUrl(result.path) });
    } catch (error) {
      setIssue(error.message);
    } finally {
      setUploading(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    try {
      const body = campaignBody(form);
      for (const key of ["image", "mobileImage", "logo", "video"]) {
        if (body[key] && !previewMedia(body[key])) throw Error("Use HTTPS links or site paths for artwork.");
      }
      if (form._id && !["draft", "ended", "expired"].includes(initial.status) &&
          !window.confirm("Saving these changes returns the campaign to draft and removes it from display. Continue?")) return;
      save(form._id, body);
    } catch (error) { setIssue(error.message); }
  }
  function field(key, label, maxLength, options = {}) {
    return <label>{label}
      <input maxLength={maxLength} value={form[key]} onChange={e => change({ [key]: e.target.value })} {...options} />
    </label>;
  }
  const first = form.productIds.length ? products.find(p => productId(p) === form.productIds[0]) : products[0];
  return <form onSubmit={submit} className="bp-editor">
    <fieldset disabled={busy || uploading}>
      <legend>{form._id ? "Edit promotion" : "Create brand promotion"}</legend>
      <section className="bp-panel bp-grid">
        <label>Brand
          <input list="bp-brands" maxLength={100} required value={form.brand} onChange={event => {
            change(changeBrand(form, event.target.value));
            setQuery("");
          }}/>
          <datalist id="bp-brands">{brands.map(row => <option key={row.key} value={row.name}/>)}</datalist>
          <small>Changing the brand resets product choices, copy and artwork.</small>
        </label>
        {field("name", "Internal campaign name", 100, { required: true })}
        <label>Campaign type
          <select value={form.kind} onChange={e => change({
            kind: e.target.value, sponsored: form.sponsored || paidKinds.has(e.target.value),
          })}>
            {!kinds[form.kind] && <option value={form.kind}>{form.kind}</option>}
            {Object.entries(kinds).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          </select>
        </label>
        <label className="bp-choice">
          <input type="checkbox" checked={form.sponsored} disabled={paidKinds.has(form.kind)}
            onChange={e => change({ sponsored: e.target.checked })}/> Sponsored placement
        </label>
        <label>Category (optional)
          <input value={form.category} maxLength={100}
            onChange={e => change({ category: e.target.value, productIds: [] })} />
          <small>Changing the category resets manual selections.</small>
        </label>
        {field("priority", "Placement priority (0–100)", undefined, { type: "number", min: 0, max: 100, required: true })}
        <ProductPicker key={form.brand} {...{ form, products, change, query, setQuery, productStatus }}/>
      </section>
      <div className="bp-split">
        <section className="bp-panel bp-stack">
          <div className="bp-actions">
            <h2>Campaign creative</h2>
            <button type="button" disabled={!form.brand.trim()} onClick={() => change(createCopy(form))}>Fill blank copy</button>
          </div>
          <p>Use editorial copy. Leave discount amounts and price claims to the verified product cards.</p>
          {field("headline", "Headline", 100)}
          <label>Description
            <textarea rows="3" maxLength={300} value={form.description} onChange={e => change({ description: e.target.value })}/>
          </label>
          {field("cta", "Button label", 40)}
          <details>
            <summary>Artwork & video</summary>
            <p>Use authorised public assets. Uploads get a public link immediately, even in drafts. Static PNG, WebP or JPEG up to 700 KB.</p>
            {[["image", "Desktop banner"], ["mobileImage", "Mobile banner"], ["logo", "Brand logo"]].map(([key, name]) =>
              <div className="bp-asset" key={key}>
                {field(key, name + " URL", 1500)}
                <input type="file" aria-label={"Upload " + name} accept="image/png,image/jpeg,image/webp"
                  onChange={event => { upload(key, event.target.files[0]); event.target.value = ""; }}/>
              </div>)}
            {field("video", "Video URL", 1500)}
          </details>
          {uploading && <p role="status">Uploading artwork…</p>}
        </section>
        <Preview form={form} product={first}/>
      </div>
      <section className="bp-panel bp-grid">
        <h2 className="bp-wide">Schedule & placements</h2>
        {field("startsAt", "Start (IST)", undefined, { type: "datetime-local" })}
        {field("endsAt", "End (IST)", undefined, { type: "datetime-local" })}
        <div className="bp-actions bp-wide">
          {Object.entries(placements).map(([key, label]) => <label key={key} className="bp-choice">
            <input type="checkbox" checked={form.placements.includes(key)}
              onChange={() => change({ placements: move(form.placements, key) })}/>{label}
          </label>)}
        </div>
        {form.placements.includes("category") && !form.category.trim() &&
          <p className="bp-wide bp-warning">Select a category before publishing this placement.</p>}
        {overlap.length > 0 && <p className="bp-wide bp-warning">
          Overlapping placement times with {overlap.map(c => c.name).join(", ")}. Review priority before publishing.
        </p>}
      </section>
      {(issue || alert) && <p role="alert">{issue || alert}</p>}
      <div className="bp-actions bp-save">
        <button className="bp-primary" type="submit">{busy ? "Saving…" : "Save draft"}</button>
        <button type="button" onClick={() => { if (!dirty || window.confirm("Discard unsaved changes?")) close(); }}>Cancel</button>
        <small>Publish or schedule after saving.</small>
      </div>
    </fieldset>
  </form>;
}
