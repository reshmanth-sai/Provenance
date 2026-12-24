import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS, cheat } from "./cheat";

test("each way of cheating is caught by the check the home page says catches it", async () => {
  const seen = [];
  for (const step of STEPS) {
    const { details, included, signed, saved } = await cheat(step);
    seen.push([step, details, included, signed, saved].join(" "));
  }
  assert.deepEqual(seen, [
    "nothing ok ok ok ok",
    "page bad ok ok ok",
    "entry ok bad ok ok",
    "summary ok ok bad bad",
    "signature ok ok ok bad",
  ]);
});
