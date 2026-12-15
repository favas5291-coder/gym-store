import { test } from "node:test";
import assert from "node:assert/strict";
import { helpContent, languages } from "../src/pages/helpContent.js";

test("all help languages preserve API categories, actual destinations and form limits", () => {
  const baseline = helpContent("en");
  const categories = [
    "General",
    "Product question",
    "Order issue",
    "Delivery",
    "Return or exchange",
    "Payment question",
  ];
  const paths = new Set(["/orders", "/compare", "/cart", "/offers", "/saved"]);
  assert.deepEqual(Object.keys(languages), ["en", "hi", "ml"]);
  for (const language of Object.keys(languages)) {
    const { guides, topics } = helpContent(language);
    assert.deepEqual(Object.keys(topics), categories);
    assert.equal(guides.length, baseline.guides.length);
    assert.equal(new Set(guides.map((guide) => guide.question)).size, guides.length);
    for (const [index, guide] of guides.entries()) {
      assert.equal(guide.id, baseline.guides[index].id);
      assert.equal(guide.category, baseline.guides[index].category);
      assert.equal(guide.path, baseline.guides[index].path);
      assert.ok(topics[guide.category]);
      assert.ok(guide.question && guide.question.length <= 120);
      if (guide.path) assert.ok(paths.has(guide.path) && guide.link);
      if (language !== "en") {
        assert.notEqual(guide.question, baseline.guides[index].question);
        assert.notEqual(guide.answer, baseline.guides[index].answer);
      }
    }
  }
});
