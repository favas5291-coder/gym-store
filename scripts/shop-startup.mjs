// Serialized immediately after the mount point. React owns it from the first
// commit. Reuse the already-started route response and never request prices here.
export function showShopLinks() {
  const root = document.getElementById("app");
  const early = window.__gymdrobeCatalogueRequest;
  if (!root || !early?.body || location.pathname !== "/shop") return;
  const route = location.href;
  early.body.then(data=>{
    if (root.hasChildNodes() || route !== location.href || data?.view !== "cards" ||
        !data.success || !Array.isArray(data.products)) return;
    const panel = document.createElement("section");
    panel.style.cssText="max-width:1000px;margin:0 auto;padding:24px 16px;color:#103f38;font:16px system-ui";
    panel.setAttribute("aria-label","Product preview");
    const heading = document.createElement("p");
    heading.textContent = "GymDrobe  ·  Loading prices and options…";
    heading.style.cssText="padding:18px 0;font-weight:600";
    const grid = document.createElement("div");
    grid.style.cssText="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,45%),1fr));gap:14px";
    for (const item of data.products.slice(0,matchMedia("(max-width:760px)").matches?2:4)) {
      const id = item?._id || item?.id;
      if (!/^[a-f0-9]{24}$/i.test(id) || !item.name || item.isActive===false) continue;
      const card = document.createElement("a");
      card.href="/product/"+id;
      card.style.cssText="display:grid;gap:10px;align-content:start;font-weight:600;color:inherit;text-decoration:none";
      const image = document.createElement("img");
      image.alt="";
      image.style.cssText="width:100%;aspect-ratio:4/5;object-fit:cover;background:#f1f5f2;border-radius:10px";
      const links=document.querySelectorAll('link[rel="preload"][as="image"][imagesrcset]');
      const photo=links[grid.childElementCount];
      // Only reuse a hint if it belongs to this exact product. Otherwise the
      // preview stays text-only until the normal responsive gallery takes over.
      if(photo && [item.image,...(Array.isArray(item.images)?item.images:[])].some(src=>{
        try {return new URL(src,location.origin).pathname===new URL(photo.href).pathname} catch{return false}
      })){
        image.sizes=photo.imageSizes;
        image.srcset=photo.imageSrcset;
        image.src=photo.href;
        card.append(image);
      }
      card.append(document.createTextNode(String(item.name)));
      grid.append(card);
    }
    if(grid.childElementCount){panel.append(heading,grid);root.append(panel)}
  }).catch(()=>{});
}
