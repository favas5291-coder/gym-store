import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { heroMedia } from "../data/campaignMedia.js";
import "../pages/PlayPage.css";

// This is an editorial film, kept separate from the tagged product feed.
export default function CampaignFilm() {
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

