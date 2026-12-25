import assert from "node:assert/strict";
import { test } from "node:test";
import { linkedInUrl } from "./linkedin";

test("the LinkedIn link carries the degree and its check page", () => {
  const url = new URL(linkedInUrl({ id: "abc", title: "BSc & Honours", institution: "Westmere University", issueDate: "2026-01-01T00:00:00.000Z" }, "https://p.test"));
  assert.equal(url.origin + url.pathname, "https://www.linkedin.com/profile/add");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    startTask: "CERTIFICATION_NAME", name: "BSc & Honours", organizationName: "Westmere University", issueYear: "2026", issueMonth: "1", certUrl: "https://p.test/verify/abc", certId: "abc",
  });
  assert.equal(new URL(linkedInUrl({ id: "abc", title: "BSc", institution: null, issueDate: null }, "https://p.test")).searchParams.has("issueYear"), false);
});
