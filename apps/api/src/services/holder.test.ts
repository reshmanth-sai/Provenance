import test from "node:test";
import assert from "node:assert/strict";
import { isShortFormOf } from "./holder.js";
import { compareNames } from "./issuer-connectors/executor.js";

test("a page may shorten the recorded name but not add to it", () => {
  for (const [shown, recorded] of [["Alex Rivera", "Alex James Rivera"], ["Alex J. Rivera", "Alex James Rivera"], ["José Núñez", "JOSE NUNEZ"], ["李明", "李明"]]) {
    assert.equal(isShortFormOf(shown, recorded), true, shown);
  }
  for (const [shown, recorded] of [["Alex Rivera Stone", "Alex Rivera"], ["Priya Sharma", "Priya"], ["Li Na", "Ana Li"], ["", "Alex"], ["...", "..."]]) {
    assert.equal(isShortFormOf(shown, recorded), false, shown);
  }
});

test("names in other scripts are compared, not ignored", () => {
  assert.equal(compareNames("आशा राव", "प्रिया शर्मा"), false);
  assert.equal(compareNames("आशा राव", "आशा राव"), true);
  assert.equal(compareNames("Alex James Rivera", "alex rivera"), true);
});
