import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Heart, Play, Share2 } from "lucide-react";
import { useStore } from "../context/StoreContext.jsx";
import { useCatalog } from "../context/CatalogContext.jsx";
import { ProductImage, productPath, resolveProductImage } from "../components/StorefrontShared.jsx";
import { playClips, playSelection } from "../utils/playFeed.js";
import { isNativeApp } from "../native/platform.js";
import { heroMedia } from "../data/campaignMedia.js";
import "./PlayPage.css";

// This is an editorial film, kept separate from the tagged product feed.
function CampaignFilm() {
  const video = useRef(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const player = video.current;
    const pause = () => player.pause();
    const hidden = () => { if (document.hidden) pause(); };
    const observer = typeof IntersectionObserver === "undefined" ? null :
      new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) pause(); });
    observer?.observe(player);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", hidden);
      pause();
    };
  }, []);
  return <article className="gd-film">
    <h2>In training</h2>
    <p>GymDrobe editorial · AI-generated film</p>
    <video ref={video} poster={heroMedia.mobile} src="/media/campaign/hero-mobile.mp4"
      controls playsInline preload="none" onError={() => setFailed(true)}
      aria-label="In training, a silent film about preparing for a workout, training and recovery"/>
    {failed && <p role="alert">Film unavailable. <button type="button"
      onClick={() => { setFailed(false); video.current.load(); }}>Reload film</button></p>}
    <Link to="/shop">Browse the collection <ArrowRight size={16}/></Link>
  </article>;
}

function Post({ clip, open, setActive, saved }) {
  const { toggleWishlist } = useStore();
  const { product, id, media, brand } = clip;
  const [feedback, setFeedback] = useState("");
  const [failed, setFailed] = useState(false);
  const frame = useRef(null);
  const to = productPath(id);
  const title = product.name + " video";
  const youtube = media.kind === "youtube";

  // Only the selected media may be mounted. Removing it also stops a cross-origin iframe.
  useEffect(() => {
    if (!open) return;
    const stop = () => setActive(current => current === id ? "" : current);
    const hidden = () => { if (document.hidden) stop(); };
    const observer = typeof IntersectionObserver === "undefined" ? null :
      new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) stop(); });
    observer?.observe(frame.current);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [id, open, setActive]);

  async function share() {
    const url = new URL("/play", isNativeApp() ? "https://www.gymdrobe.com" : window.location.origin);
    url.searchParams.set("clip", id);
    setFeedback("");
    try {
      if (isNativeApp()) {
        const { Share } = await import("@capacitor/share");
        await Share.share({ title: product.name, url: url.href });
      } else if (navigator.share) await navigator.share({ title: product.name, url: url.href });
      else {
        await navigator.clipboard.writeText(url.href);
        setFeedback("Link copied");
      }
    } catch (error) {
      if (error?.name !== "AbortError") setFeedback(url.href);
    }
  }

  return <article className="gd-post">
    <header>
      {brand ? <Link to={"/brands/store/" + encodeURIComponent(brand)}>{brand}</Link> : <strong>{product.name}</strong>}
      <button type="button" aria-label={"Save " + product.name + " to wishlist"}
        aria-pressed={saved} onClick={() => toggleWishlist(product)}>
        <Heart size={20} fill={saved ? "currentColor" : "none"} />
      </button>
      <button type="button" onClick={share} aria-label={"Share " + title}><Share2 size={19}/></button>
    </header>
    <div ref={frame} className="gd-post-screen">
      {!open ?
        <button type="button" className="gd-start-video" aria-label={"Watch " + title}
          onClick={() => { setFailed(false); setActive(id); }}>
          <ProductImage product={product} decorative sizes="(max-width: 560px) 100vw, 520px" />
          <span className="gd-play-overlay"><Play fill="white" size={25}/></span>
          {youtube && <small>Play on YouTube · Connects to YouTube</small>}
        </button> :
        youtube ?
          <iframe title={title} src={media.src} allowFullScreen
            allow="encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin"/> :
          <video src={media.src} aria-label={title} poster={resolveProductImage(product.image) || undefined}
            playsInline autoPlay controls preload="none"
            onError={() => { setFailed(true); setActive(current => current === id ? "" : current); }} />}
    </div>
    {failed && <p role="alert">Video unavailable. Try again or view product photos.</p>}
    <p role="status">{feedback}</p>
    <Link className="gd-shop-post" to={to}>
      <ProductImage product={product} decorative sizes="48px" />
      <strong>{product.name}</strong>
      <span>View item <ArrowRight size={15} /></span>
    </Link>
  </article>;
}

export default function PlayPage() {
  const { products, loading, error, refreshProducts } = useCatalog();
  const { wishlist } = useStore();
  const [params] = useSearchParams();
  const pinned = params.get("clip") || "";
  const [active, setActive] = useState("");
  const [category, setCategory] = useState("");
  const [tab, setTab] = useState("For you");
  const [limit, setLimit] = useState(6);
  const clips = useMemo(() => playClips(products), [products]);
  const covers = new Map(clips.filter(c => c.category).map(c => [c.category, c.product]));
  const categories = [...covers.keys()];
  const tabs = ["For you"];
  if (clips.some(c => Date.parse(c.product.createdAt))) tabs.push("New");
  if (clips.some(c => c.product.reviewCount > 0)) tabs.push("Popular");
  tabs.push("Saved");
  const currentTab = tabs.includes(tab) ? tab : tabs[0];
  const currentCategory = categories.includes(category) ? category : "";
  const feed = useMemo(() => playSelection(clips, wishlist, {
    tab: currentTab, category: currentCategory, pinned,
  }), [clips, wishlist, currentTab, currentCategory, pinned]);
  const saved = new Set(wishlist.map(p => String(p.id)));
  function choose(setter, value) {
    setActive("");
    setLimit(6);
    setter(value);
  }

  return <section className="gd-play" aria-labelledby="gd-play-title">
    <h1 id="gd-play-title">GymDrobe <em>Play</em></h1>
    {loading ? <div role="status" className="gd-play-loading">Loading videos…</div> :
      error ? <div role="alert">Videos couldn't load. <button type="button" onClick={() => refreshProducts()}>Retry</button></div> :
      !clips.length ? <CampaignFilm/> :
      <>
        {pinned && !clips.some(c => c.id === pinned) && <p role="status">That video is unavailable. Browse more below.</p>}
        {categories.length > 1 && <div role="group" className="gd-play-topics" aria-label="Workout categories">
          {categories.map(name => {
            const cover = covers.get(name);
            return <button key={name} type="button" aria-pressed={currentCategory === name}
              onClick={() => choose(setCategory, currentCategory === name ? "" : name)}>
              <ProductImage product={cover} decorative sizes="76px" />
              <span>{name}</span>
            </button>;
          })}
        </div>}
        <div className="gd-play-tabs" role="group" aria-label="Filter videos">
          {tabs.map(t => <button key={t} type="button" aria-pressed={currentTab === t}
            onClick={() => choose(setTab, t)}>{t}</button>)}
        </div>
        {currentTab === "Popular" && <small>Sorted by product review count</small>}
        {currentTab === "New" && <small>Newest product listings first</small>}
        {currentCategory && <button type="button" className="gd-clear-topic" onClick={() => choose(setCategory, "")}>Clear category ×</button>}
        {!feed.length && <p role="status">No saved videos here. Tap the heart on a video to save its product.</p>}
        {feed.slice(0, limit).map(clip => <Post clip={clip} key={clip.id + ":" + clip.media.url}
          saved={saved.has(clip.id)} open={active === clip.id} setActive={setActive}/>)}
        {limit < feed.length && <button type="button" className="gd-play-more" onClick={() => setLimit(n => n + 6)}>Show more videos</button>}
      </>}
  </section>;
}
