import assert from "node:assert/strict";
import { test } from "node:test";
import { copyIn } from "./facts";

test("the copy is found in a link that another app has changed a little", () => {
  const link = "https://site.example/verify/facts#";
  assert.equal(copyIn(`${link}a.b.c~d~e~`), "a.b.c~d~e~");
  assert.equal(copyIn(`${link}a.b.c%7Ed%7ee%7E`), "a.b.c~d~e~");
  assert.equal(copyIn(`See ${link}a.b.c~d~. Thanks`), "a.b.c~d~");
  assert.equal(copyIn(link), "");
});
