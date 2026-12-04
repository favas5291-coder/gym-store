import edges from "./cataloguePhotoEdges.json" with { type: "json" };

// A compact lookup of border colours measured from published studio photos.
// Unknown photos and white packshots get a neutral white frame.
function edgeProfile(source) {
  let hash = 2166136261;
  for (let i = 0; i < source.length; i++) hash = Math.imul(hash ^ source.charCodeAt(i), 16777619);
  return edges[(hash >>> 0).toString(16)] || "ffffff";
}

export function blendPhotoFrame(image, source) {
  const profile = edgeProfile(source);
  if (profile.length === 6) {
    image.style.background = "#" + profile;
    return;
  }
  const colors = profile.match(/.{6}/g).map(color => "#" + color);
  const hasSideMargins = image.naturalWidth * image.clientHeight < image.naturalHeight * image.clientWidth;
  const gradient = (direction, start) => `linear-gradient(to ${direction}, ${colors.slice(start, start + 4).join(", ")})`;
  image.style.background = hasSideMargins
    ? `${gradient("bottom", 0)} left / 50% 100% no-repeat, ${gradient("bottom", 4)} right / 50% 100% no-repeat`
    : `${gradient("right", 8)} top / 100% 50% no-repeat, ${gradient("right", 12)} bottom / 100% 50% no-repeat`;
}
