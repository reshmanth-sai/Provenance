import { test } from "node:test";
import assert from "node:assert/strict";
import { againstCheckpoints, computeEntryHash, entryText, verifyEvents, CURRENT_HASH_VERSION } from "./hash-chain.js";

type Entry = Parameters<typeof verifyEvents>[0][number];

/** Builds a valid chain: optional legacy v1 entries first, then current ones. */
function buildChain(legacyCount: number, v2Count: number): Entry[] {
  const events: Entry[] = [];
  let prevHash: string | null = null;
  for (let i = 0; i < legacyCount + v2Count; i++) {
    const hashVersion = i < legacyCount ? 1 : CURRENT_HASH_VERSION;
    const seq = i + 1;
    const canonicalData = { credentialId: `c${seq}`, eventType: "verified", n: seq };
    const meta = { issuerId: "i1", credentialId: `c${seq}`, eventType: "verified", createdBy: "u1" };
    const contentHash = computeEntryHash({ hashVersion, seq, prevHash, canonicalData, ...meta });
    events.push({ id: `e${seq}`, seq, hashVersion, prevHash, contentHash, canonicalData, ...meta });
    prevHash = contentHash;
  }
  return events;
}

test("a valid mixed legacy + v2 chain verifies", () => {
  const result = verifyEvents(buildChain(2, 3));
  assert.equal(result.chainValid, true);
  assert.equal(result.firstBreak, null);
});

test("editing a v2 entry's data is detected", () => {
  const chain = buildChain(0, 3);
  chain[1].canonicalData = { credentialId: "c2", eventType: "revoked", n: 2 };
  const result = verifyEvents(chain);
  assert.equal(result.chainValid, false);
  assert.equal(result.firstBreak, "e2");
  assert.deepEqual(result.events.map((e) => e.result), ["valid", "modified", "depends_on_invalid"]);
});

test("the old two-row rewrite attack no longer works on v2 entries", () => {
  // Attacker edits entry 2, recomputes its hash, and repoints entry 3's prevHash.
  const chain = buildChain(0, 3);
  chain[1].canonicalData = { forged: true };
  chain[1].contentHash = computeEntryHash(chain[1]);
  chain[2].prevHash = chain[1].contentHash;
  const result = verifyEvents(chain);
  assert.equal(result.chainValid, false);
  assert.equal(result.firstBreak, "e3"); // entry 3's own hash covers the old prevHash
});

test("deleting an entry is detected through the sequence gap", () => {
  const chain = buildChain(0, 3);
  chain.splice(1, 1);
  assert.equal(verifyEvents(chain).chainValid, false);
});

test("v2 and v3 hashes commit to position and every column a verifier reads", () => {
  const base = {
    hashVersion: 2, seq: 1, prevHash: null, canonicalData: { a: 1 },
    issuerId: "i1", credentialId: "c1", eventType: "verified", createdBy: "u1",
  };
  for (const hashVersion of [2, 3]) {
    for (const change of [
      { seq: 2 }, { prevHash: "x" }, { issuerId: "i2" }, { credentialId: "c2" },
      { eventType: "revoked" }, { createdBy: "u2" }, { canonicalData: { a: 2 } },
    ]) {
      assert.notEqual(computeEntryHash({ ...base, hashVersion }), computeEntryHash({ ...base, hashVersion, ...change }), JSON.stringify(change));
    }
  }
});

test("relabelling an event (unhashed column in v1 days) is detected in v2", () => {
  const chain = buildChain(0, 3);
  chain[1].eventType = "revoked";
  assert.equal(verifyEvents(chain).firstBreak, "e2");
});

test("downgrading a v2 entry to v1 is rejected even with a recomputed v1 hash", () => {
  const chain = buildChain(1, 2);
  const last = chain[2];
  last.hashVersion = 1;
  last.contentHash = computeEntryHash(last);
  assert.equal(verifyEvents(chain).firstBreak, "e3");
});

test("unknown hash versions and a non-null genesis prevHash are rejected", () => {
  const unknown = buildChain(0, 2);
  unknown[0].hashVersion = 99;
  assert.equal(verifyEvents(unknown).chainValid, false);

  const genesis = buildChain(0, 1);
  genesis[0].prevHash = "abc";
  genesis[0].contentHash = computeEntryHash(genesis[0]);
  assert.equal(verifyEvents(genesis).chainValid, false);
});

test("a rebuilt or shortened chain contradicts its checkpoints", () => {
  const chain = buildChain(0, 5);
  const points = [2, 4].map((seq) => ({ seq, headHash: chain[seq - 1].contentHash }));
  const check = (events: Entry[], signed = true) => {
    const { chainValid, firstBreak, events: seen } = againstCheckpoints(verifyEvents(events), events, points, signed);
    return [chainValid, firstBreak, seen.map((e) => e.result).join(" ")];
  };
  assert.deepEqual(check(chain), [true, null, "valid valid valid valid valid"]);

  // Entry 3 is replaced and every later hash recomputed, so the chain alone looks fine.
  const rebuilt = structuredClone(chain);
  rebuilt[2].canonicalData = { forged: true };
  for (let i = 2; i < rebuilt.length; i++) {
    rebuilt[i].prevHash = rebuilt[i - 1].contentHash;
    rebuilt[i].contentHash = computeEntryHash(rebuilt[i]);
  }
  assert.equal(verifyEvents(rebuilt).chainValid, true);
  assert.deepEqual(check(rebuilt), [false, "e3", "valid valid rewritten rewritten rewritten"]);

  assert.deepEqual(check(chain.slice(0, 3)), [false, "e3", "valid valid rewritten"]);
  assert.deepEqual(check(chain.slice(0, 2)), [false, null, "valid valid"]);
  assert.deepEqual(check(chain, false), [false, "e3", "valid valid rewritten rewritten rewritten"]);
});

test("the public text of an entry leaves out what the check page may not show", () => {
  const [entry] = buildChain(0, 1);
  entry.createdBy = "staff-7";
  entry.canonicalData = { credentialTitle: "MSc", issueDate: "2024-03-05T00:00:00.000Z", candidateId: "person-9", certificateNumber: "N-1", reason: "note" };
  const text = entryText(entry);
  assert.ok(text.includes('"title":"MSc"') && text.includes('"year":2024'));
  for (const secret of ["staff-7", "person-9", "N-1", "note", "03-05"]) assert.ok(!text.includes(secret), secret);
});
