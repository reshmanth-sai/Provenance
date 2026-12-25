// Walks every page as each kind of user, in both themes, at phone and desktop width, and fails on any axe finding.
// Needs a running local copy with a freshly seeded database, because passkey setup happens only once:
//   A11Y_URL=http://localhost:3000 npm run test:a11y -w apps/web
import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright";

const BASE = process.env.A11Y_URL ?? "http://localhost:3000";
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const TOKEN = `#token=${"a".repeat(43)}`;

const button = (name) => async (page) => {
  await page.getByRole("button", { name }).first().click();
  await page.locator("dialog[open]").waitFor();
};

/** Only phones have the More sheet. */
const more = async (page) => {
  if (page.viewportSize().width < 1024) await button("More")(page);
};

/** Chooses a CSV and waits for the answer about its lines. */
const file = (line) => async (page) => {
  await page.locator("#degreesFile").setInputFiles({ name: "class.csv", mimeType: "text/csv", buffer: Buffer.from(`Email,Name,Title,Kind,Date,Certificate number\n${line}`) });
  await page.locator("main ul strong, #dateOrder").first().waitFor();
};

const aFile = async (page) => {
  await page.setInputFiles("input[type=file]", new URL("../../../test-fixtures/clean-degree.pdf", import.meta.url).pathname);
  await page.getByRole("button", { name: "Check another file" }).waitFor();
};
// Shown only when the API has keys for them. Made-up ones will do: nothing is pressed.
const helpers = async (page) => {
  await page.setInputFiles("#documentFile", new URL("../../../test-fixtures/clean-degree.pdf", import.meta.url).pathname);
  await page.getByRole("button", { name: "Fill in the form from this file" }).waitFor();
  await page.getByRole("button", { name: "Get it from DigiLocker" }).waitFor();
};
const alertsOn = async (page) => {
  await page.fill("#alertUrl", "https://hooks.example.com/provenance");
  await page.getByRole("button", { name: "Turn on alerts" }).click();
  await page.getByText("Signing secret", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Turn off" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "Turn off" }).click();
  await page.locator("#alertUrl").waitFor();
};
const leaving = async (page) => {
  await page.getByRole("button", { name: "Delete my account" }).click();
  await page.locator("#password").waitFor();
};
const newKey = async (page) => {
  await page.fill("#keyName", "Hiring system");
  await page.getByRole("button", { name: "Create key" }).click();
  await page.locator("code").first().waitFor();
};

// [address, what must be on screen before checking, a dialog to open]
const VISITS = {
  public: [
    ["/", "h1"], ["/login", "h1"], ["/register", "h1"], ["/register/institution", "h1"], ["/register/employer", "h1"], ["/employers", "pre"], ["/privacy", "h1"], ["/forgot-password", "h1"],
    ["/verify-email", "h1"], [`/reset-password${TOKEN}`, "h1"], [`/accept-invite${TOKEN}`, "h1"],
    ["/verify", "h1"], ["/verify", "h1", aFile], ["/verify/facts#cut-short", "h1"], ["/verify/example", "dl"], ["/verify/cred-clara-stanford-ms", "dl"], ["/verify/cred-alex-aws-revoked", "dl"],
    ["/verify/no-such-record", "h1"], ["/u/clara_o", "li"], ["/u/no-such-person", "h1"],
    ["/how-it-works", "main li"], ["/institutions", "main li"], ["/institutions?q=no-such-place", "h1"], ["/institutions/westmere-university", "dl"], ["/institutions/nobody", "h1"], ["/no-such-page", "h1"],
    ["/hi", "h1"], ["/hi/verify", "h1"], ["/hi/verify/facts#cut-short", "h1"], ["/hi/verify/example", "dl"], ["/hi/verify/cred-alex-aws-revoked", "dl"], ["/hi/verify/no-such-record", "h1"], ["/hi/how-it-works", "main li"], ["/hi/privacy", "h1"],
  ],
  graduate: [["/dashboard", "main li"], ["/dashboard", "main li", more], ["/dashboard", "main li", button(/^Share only some facts/)], ["/dashboard/upload", "form", helpers], ["/dashboard/profile", "form"], ["/dashboard/privacy", "#emails-hint"], ["/dashboard/privacy", "#emails-hint", button("Erase my name")], ["/dashboard/privacy", "#emails-hint", leaving], ["/keys", "form"], ["/keys", "form", newKey], ["/keys", "#alertUrl", alertsOn]],
  institution: [
    ["/issuer/queue", "main li"], ["/issuer/queue", "main li", more], ["/issuer/queue/req-clara-cloud-pending", "dl"],
    ["/issuer/queue/req-clara-cloud-pending", "dl", button("Yes, confirm it")],
    ["/issuer/queue/req-clara-cloud-pending", "dl", button("Turn it down")],
    ["/issuer/credentials", "main li"], ["/issuer/credentials", "main li", button(/^Withdraw/)],
    ["/issuer/issue", "form"], ["/issuer/issue/many", "dl"], ["/issuer/issue/many", "dl", file("a@b.edu,Asha Rao,BSc,,2026-06-30,7")], ["/issuer/issue/many", "dl", file("nobody,Asha Rao,BSc,medal,2026-06-31,7")], ["/issuer/issue/many", "dl", file("a@b.edu,Asha Rao,BSc,,01/02/2026,7")], ["/issuer/overview", "main li"], ["/issuer/chain", "main li"], ["/issuer/team", "main li"], ["/issuer/domain", "h1"], ["/security", "main li"],
  ],
  admin: [["/admin", "h1"], ["/admin/institutions", "main li"], ["/admin/users", "main li"], ["/admin/audit-log", "main li"]],
};
const ACCOUNTS = {
  graduate: ["candidate@provenance.test", "CandidatePass123!", "/dashboard"],
  institution: ["issuer@provenance.test", "IssuerPass123!", "/issuer/queue"],
  admin: ["admin@provenance.test", "AdminPass123!", "/admin"],
};
// Only shown on the way in, or only sends the visitor elsewhere.
const ELSEWHERE = new Set(["/passkey", "/issuer/register"]);

const found = new Map();
let checks = 0;

async function check(page, label) {
  await page.evaluate(AXE);
  const { violations } = await page.evaluate((tags) => window.axe.run(document, { runOnly: tags, resultTypes: ["violations"] }), TAGS);
  checks++;
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (wide > 0) violations.push({ id: "sideways-scroll", impact: "serious", help: `The page is ${wide}px too wide`, nodes: [] });
  for (const v of violations) {
    for (const n of v.nodes.length ? v.nodes : [{ target: ["page"], any: [] }]) {
      const key = `${v.impact} ${v.id}: ${v.help}\n    ${n.target.join(" ")}${n.any[0] ? `\n    ${n.any[0].message}` : ""}`;
      found.set(key, [...(found.get(key) ?? []), label]);
    }
  }
}

async function signIn(page, [email, password, home]) {
  await page.goto(`${BASE}/login`);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click("main form button[type=submit]");
  if (home === "/dashboard") return page.waitForURL(`**${home}`);
  await page.waitForURL("**/passkey");
  await page.getByRole("button", { name: "Create passkey" }).waitFor();
  await check(page, "/passkey");
  await page.getByRole("button", { name: "Create passkey" }).click();
  await page.getByRole("button", { name: "I have saved them" }).waitFor();
  await check(page, "/passkey (recovery codes)");
  await page.getByRole("button", { name: "I have saved them" }).click();
  await page.waitForURL(`**${home}`);
}

// A new page must be added above, or this fails.
const visited = Object.values(VISITS).flat().map(([path]) => path.replace(/#.*/, ""));
const missed = globSync("**/page.tsx", { cwd: new URL("../app", import.meta.url).pathname })
  .map((file) => `/${file.replace(/\/?page\.tsx$/, "")}`)
  .filter((route) => !ELSEWHERE.has(route) && !visited.some((path) => new RegExp(`^${route.replace(/\[\w+\]/g, "[^/]+")}$`).test(path)));
if (missed.length) throw new Error(`Pages this check never opens: ${missed.join(", ")}`);

const browser = await chromium.launch();
await Promise.all(Object.entries(VISITS).map(async ([who, visits]) => {
  // Reduced motion, so nothing is measured halfway through a fade.
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(90_000); // long, because a busy computer may pause the browser
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  if (ACCOUNTS[who]) await signIn(page, ACCOUNTS[who]);
  for (const theme of ["light", "dark"]) {
    await page.goto(`${BASE}/login`);
    await page.evaluate((t) => localStorage.setItem("provenance-theme", t), theme);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [path, ready, open] of visits) {
        await page.goto("about:blank"); // a changed #fragment alone would not reload
        await page.goto(BASE + path);
        await page.locator(ready).first().waitFor();
        await page.waitForLoadState("networkidle");
        const landed = new URL(page.url()).pathname;
        if (landed !== path.replace(/[?#].*/, "")) throw new Error(`${who} was sent from ${path} to ${landed}`);
        if (open) await open(page);
        await check(page, `${path.replace(TOKEN, "")}${open ? " (dialog)" : ""} ${theme} ${width}`);
      }
    }
  }
  await context.close();
}));
await browser.close();

for (const [what, where] of found) console.log(`\n${what}\n    on ${where.slice(0, 4).join(", ")}${where.length > 4 ? ` and ${where.length - 4} more` : ""}`);
console.log(`\n${checks} checks, ${found.size} different problems`);
process.exit(found.size ? 1 : 0);
