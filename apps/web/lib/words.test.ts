import assert from "node:assert/strict";
import { readFileSync, globSync } from "node:fs";
import test from "node:test";
import PAGES from "./hi/pages";
import PARTS from "./hi/parts";
import SHELL from "./hi/shell";
import { hasHindi, hindi, inEnglish, inHindi, isHindi } from "./words";

const LISTS = { PAGES, PARTS, SHELL };
const blanks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();

// The type checker finds a missing sentence. This finds one that lost its blank, or that no page says any more.
test("every Hindi sentence has the same blanks as the English one, and is still used", () => {
  const source = globSync("{app,components}/**/*.tsx").map((file) => readFileSync(file, "utf8")).join("\n");
  for (const [list, words] of Object.entries(LISTS)) {
    for (const [en, hi] of Object.entries(words)) {
      assert.equal(blanks(hi), blanks(en), `${list}: ${en}`);
      if (en !== hi) assert.match(hi, /[\u0900-\u097f]/, `${list}: ${en}`);
      const built = ["Switch to", "certificate", "transcript", "license"].some((w) => en.startsWith(w));
      if (!built) assert.ok(source.includes(`"${en}"`), `${list}: nothing says “${en}”`);
    }
  }
});

test("a name goes into the sentence as it is", () => {
  const t = hindi(PARTS);
  assert.equal(t("{who} confirmed this.", { who: "A $& {who}" }), "A $& {who} ने इसकी पुष्टि की है।");
  assert.equal(t.date("2026-12-24T23:30:00Z"), "24 दिसंबर 2026");
  assert.equal(t("something the API made up" as "Yes"), "something the API made up");
});

test("addresses go to the twin and back, and only where there is one", () => {
  for (const path of ["/", "/verify", "/verify/example", "/how-it-works", "/privacy"]) {
    assert.ok(hasHindi(path) && isHindi(inHindi(path)), path);
    assert.equal(inEnglish(inHindi(path)), path);
  }
  for (const path of ["/login", "/history", "/institutions", "/privacy-notes"]) assert.ok(!hasHindi(path) && !isHindi(path), path);
  assert.equal(hindi(PARTS).to("/register"), "/register");
});
