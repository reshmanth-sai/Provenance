import assert from "node:assert/strict";
import { test } from "node:test";
import { accredibleConnector, badgeIn, credlyConnector } from "./issuer-connectors/badges.js";

const ID = "02b3d274-2d8d-44d7-b23d-dd7dd84393be";
const found = (text: string) => { const b = badgeIn(text); return b && `${b.connector.id} ${b.code}`; };

test("a badge link gives its ID, whatever the site added around it", () => {
  for (const link of [`https://www.credly.com/badges/${ID}`, `credly.com/badges/${ID.toUpperCase()}/public_url`, ` https://www.credly.com/badges/${ID}/linked_in_profile?t=1 `]) assert.equal(found(link), `credly ${ID}`, link);
  for (const link of [`https://www.credential.net/${ID}#gs.abc`, `credential.net/${ID}/`]) assert.equal(found(link), `accredible ${ID}`, link);
  assert.equal(found("https://www.credential.net/10000005"), "accredible 10000005");
});

test("nothing else counts as a badge link", () => {
  for (const text of [
    "", "MIT-2020-1234", ID, `http://www.credly.com/badges/${ID}`, `https://www.credly.com.evil.example/badges/${ID}`, `https://evil.example/credly.com/badges/${ID}`,
    `https://www.credly.com@evil.example/badges/${ID}`, "https://www.credly.com/badges/../../admin", "https://www.credly.com/badges/%2e%2e%2fadmin", `https://www.credly.com/users/${ID}`,
    "https://www.credential.net/group/9549", "https://www.credential.net/sign-in", `javascript:credly.com/badges/${ID}`,
  ]) assert.equal(found(text), null, text);
});

// The fields these two sites really answer with, checked on 25 December 2026.
test("the name is read only from a badge that still stands", () => {
  const credly = { state: "accepted", public: true, issued_to: "Asha Rao", expires_at_date: "2027-01-31", issuer: { summary: "issued by Example Institute" }, badge_template: { name: "Cloud Basics" } };
  const read = (data: object) => credlyConnector.parseResponse(JSON.stringify({ data }), ID);
  assert.deepEqual(read(credly), { parsedName: "Asha Rao", notFound: false, title: "Cloud Basics", by: "Example Institute", expires: "2027-01-31" });
  for (const change of [{ state: "revoked" }, { public: false }, { issued_to: null }]) assert.equal(read({ ...credly, ...change }).parsedName, null);

  const accredible = { type: "Assertion", recipient: { type: "email", hashed: true, name: "Asha Rao" }, expires: null };
  assert.equal(accredibleConnector.parseResponse(JSON.stringify(accredible), ID).parsedName, "Asha Rao");
  assert.equal(accredibleConnector.parseResponse(JSON.stringify({ ...accredible, revoked: true }), ID).parsedName, null);
});
