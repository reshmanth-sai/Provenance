import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { certificate } from "./certificate";
import { checkCopy, readCopy, type FileCopy } from "./signed-file";
// A made-up degree, signed by the API itself with a throwaway key.
import fixture from "./signed-copy.fixture.json";

const read = (name: string) => readFileSync(new URL(name, import.meta.url));
const keyOf = async (issuerId: string, keyId: string) => (issuerId === "acme-university" && keyId === fixture.keyId ? fixture.publicKey : "none");
const change = (edit: (copy: any) => void) => { const copy = structuredClone(fixture.copy) as any; edit(copy); return copy as FileCopy; };
const reread = (copy: unknown) => readCopy(Buffer.from(JSON.stringify(copy)));

test("a downloaded PDF or signed copy checks out", async () => {
  const [caslon, sans, wide] = ["caslon", "sans", "wide"].map((f) => read(`../public/fonts/${f}.ttf`));
  const pdf = await certificate(fixture.copy, null, { caslon, sans, wide });
  for (const bytes of [pdf, Buffer.from(JSON.stringify(fixture.copy))]) {
    const copy = await readCopy(bytes);
    assert.deepEqual(copy, fixture.copy);
    assert.equal(await checkCopy(copy!, keyOf), "ok");
  }
});

test("any change to the signed details is caught", async () => {
  const edits: Array<(copy: any) => void> = [
    (c) => { c.credentialSubject.identifier[0].identityHash = "Someone Else"; },
    (c) => { c.name = "Ph.D. in Computer Science"; },
    (c) => { c.awardedDate = "2020-05-20T00:00:00Z"; },
    (c) => { delete c.awardedDate; },
    (c) => { c.id = c.id.replace("cred-alex", "cred-other"); },
    (c) => { c.issuer.name = "Another University"; },
    (c) => { c.proof.created = "2027-01-01T00:00:00Z"; },
    (c) => { c.honours = "First class"; }, // unknown to the definitions, so never covered by the signature
  ];
  for (const edit of edits) assert.equal(await checkCopy(change(edit), keyOf), "bad", edit.toString());
});

test("a key that isn't the institution's is not accepted, and no answer is not a no", async () => {
  assert.equal(await checkCopy(change((c) => { c.proof.verificationMethod += "x"; }), keyOf), "foreign");
  assert.equal(await checkCopy(fixture.copy as FileCopy, async () => "closed"), "foreign");
  assert.equal(await checkCopy(fixture.copy as FileCopy, async () => null), "unknown");
});

test("a file can't bring its own meaning for the words", async () => {
  assert.equal(await reread(change((c) => { c["@context"].push({ name: "https://example.com/hidden" }); })), null);
  assert.equal(await reread(change((c) => { c.credentialSubject["@context"] = { identityHash: null }; })), null);
  assert.equal(await reread(change((c) => { c.name = { "@value": c.name }; })), null);
  assert.equal(await reread(change((c) => { c.credentialSubject.identifier.unshift({ identityHash: "Someone Else" }); })), null);
});

test("other files have nothing to check", async () => {
  assert.equal(await readCopy(read("../../../test-fixtures/clean-degree.pdf")), null);
  assert.equal(await readCopy(Buffer.from("%PDF-1.7 broken")), null);
  assert.equal(await readCopy(Buffer.from("not a file from here")), null);
  const other = await PDFDocument.create();
  other.addPage();
  await other.attach(Buffer.from('{"a":1}'), "a.json");
  assert.equal(await readCopy(await other.save()), null);
});

test("the definitions are the ones the API signs with", () => {
  for (const name of ["credentials-v2.json", "open-badges-3.0.3.json"]) assert.deepEqual(read(`./contexts/${name}`), read(`../../api/src/contexts/${name}`));
});
