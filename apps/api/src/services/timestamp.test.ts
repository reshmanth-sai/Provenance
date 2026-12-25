import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { readReply, timestampQuery } from "./timestamp.js";

test("a real reply from freetsa.org is read, and only for its own question", () => {
  const reply = fs.readFileSync(path.join(__dirname, "../../../../test-fixtures/timestamp-reply.tsr"));
  const hash = Buffer.from("4a8a6e8d164f5392a3642e92f077d2fe059c73d263f1211a7aa436353335efb9", "hex");
  const nonce = Buffer.from("00bbeac07bad471d16", "hex");
  assert.equal(readReply(reply, hash, nonce).toISOString(), "2026-12-24T05:26:12.852Z");
  assert.throws(() => readReply(reply, Buffer.alloc(32, 1), nonce), /something else/);
  assert.throws(() => readReply(reply, hash, Buffer.alloc(8, 1)), /something else/);
  assert.throws(() => readReply(Buffer.from("30053003020102", "hex"), hash, nonce), /refused/);
  assert.throws(() => readReply(Buffer.from("<html>busy</html>"), hash, nonce), /refused/);
});

test("the question names the fingerprint, and never the same number twice", () => {
  const hash = Buffer.alloc(32, 7);
  const [a, b] = [timestampQuery(hash), timestampQuery(hash)];
  assert.equal(a.query[1], a.query.length - 2);
  assert.ok(a.query.includes(hash) && a.query.includes(a.nonce));
  assert.notDeepEqual(a.nonce, b.nonce);
});
