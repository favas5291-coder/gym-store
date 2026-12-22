import test from "node:test";
import assert from "node:assert/strict";
import { playClips, playSelection } from "../src/utils/playFeed.js";

const a = { id: "a", name: "Top", brand: "One", category: "Tops", videoUrl: "https://youtu.be/12345678901", createdAt: "2026-01-01", reviewCount: 11 };
const b = { id: "b", name: "Cap", brand: "Two", category: "Hats", videoUrl: "https://cdn.example.com/gear.mp4", createdAt: "2026-02-01", reviewCount: 1 };

test("Play keeps published, validated videos and deduplicates product IDs", () => {
  const clips = playClips([a, a, b, { ...b, id: "c", videoUrl: "http://localhost/x.mp4" },
    { ...a, id: "d", isActive: false }, { ...a, id: "e", brandNeedsReview: true }, null]);
  assert.deepEqual(clips.map(c => c.id), ["a", "b"]);
  assert.equal(new URL(clips[0].media.src).hostname, "www.youtube-nocookie.com");
  assert.equal(clips[1].media.kind, "file");
});

test("Play filters by actual saved products and ranks without mutating the catalogue", () => {
  const clips = playClips([a,b]);
  const choose = options => playSelection(clips, [b], options).map(row => row.id);
  assert.deepEqual(choose(), ["b", "a"]);
  assert.deepEqual(choose({ tab: "Popular" }), ["a", "b"]);
  assert.deepEqual(choose({ tab: "New" }), ["b", "a"]);
  assert.deepEqual(choose({ tab: "Saved" }), ["b"]);
  assert.deepEqual(choose({ tab: "Saved", category: "Tops", pinned: "a" }), []);
  assert.deepEqual(choose({ pinned: "a" }), ["a", "b"]);
  assert.deepEqual(clips.map(c => c.id), ["a", "b"]);
});
