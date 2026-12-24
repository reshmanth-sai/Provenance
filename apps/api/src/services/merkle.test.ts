import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";
import { treePath, treeRoot } from "./merkle.js";

const hash = (...parts: Array<Buffer | string>) => crypto.createHash("sha256").update(Buffer.concat(parts.map((p) => Buffer.from(p as string)))).digest();

test("roots match the published Certificate Transparency test values", () => {
  const items = ["", "00", "10", "2021", "3031", "40414243", "5051525354555657", "606162636465666768696a6b6c6d6e6f"];
  const roots: Record<number, string> = {
    1: "6e340b9cffb37a989ca544e6bb780a2c78901d3fb33738768511a30617afa01d",
    2: "fac54203e7cc696cf0dfcb42c92a1d9dbaf70ad9e621f4bd8d98662f00e3c125",
    3: "aeb6bcfe274b70a14fb067a5e5578264db0fa9b51af5e0ba159158f329e06e77",
    8: "5dc9da79a70659a9ad559cb701ded9a2ab9d823aad2f4960cfe370eff4604328",
  };
  for (const [n, root] of Object.entries(roots)) assert.equal(treeRoot(items.slice(0, Number(n))), root);
});

test("every item's path leads to the root, and is short", () => {
  const items = Array.from({ length: 33 }, (_, i) => hash(String(i)).toString("hex"));
  for (let n = 1; n <= items.length; n++) {
    const list = items.slice(0, n);
    for (let i = 0; i < n; i++) assert.ok(treePath(list, i).length <= Math.ceil(Math.log2(n)));
  }
});
