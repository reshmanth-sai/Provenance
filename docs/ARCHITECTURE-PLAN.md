# Provenance: Audit and Rebuild Plan

**Date:** 18 Dec 2026  
**Status:** Proposal. Nothing in the code has been changed yet.

**How this was made:**
- I read all of `apps/api` and `packages/db`, plus the web app's layout, navigation, auth and key pages.
- I ran the web app locally with a mocked API and took screenshots at phone width (390 px) and desktop width (1440 px), in dark and light themes. They are in [docs/audit/](audit/).
- I ran `npm audit` and the type check (the type check passes).
- I researched current standards and tools. Sources are listed at the end.

---

## 0. Summary

- **The idea is right and timely.** AI has made convincing fake certificates almost free to produce. At a UNESCO discussion in July 2026, experts put the fake-degree industry at about $22B. The defence that works is checking with the institution that issued the certificate, which is what Provenance is built to do.
- **The core promise is not delivered yet.**
  - The "hash chain" does not actually link its entries.
  - Nothing is digitally signed.
  - All proof lives in our own database, so anyone verifying has to trust us.
  - The landing page claims ECDSA signatures, RFC 6962, zero-knowledge proofs and "zero vendor trust". None of these exist in the code.
- **Uploaded documents are lost on every deploy.** They are saved to the API server's own disk, and Render wipes that disk on every deploy or restart.
- **Mobile is broken for institution staff and admins.** On a phone, their menu links and the Logout button are pushed off the screen and hidden.
- **Recommendation: keep the stack** (TypeScript, Next.js, Express, Postgres on Neon, Prisma).
  - Do not add a blockchain, microservices or Redis.
  - Make the work in five phases:
    - **Phase 0:** urgent fixes (2–3 days).
    - **Phase 1:** foundations.
    - **Phase 2:** UI rebuild, mobile and PWA.
    - **Phase 3:** real cryptographic trust, using signed W3C Verifiable Credentials.
    - **Phase 4:** growth features.
    - **Phase 5:** digital wallets and a native app.

---

## 1. What exists today

```mermaid
flowchart LR
  B[Browser<br/>Next.js 14, all client-rendered] -- JWT in memory +<br/>refresh cookie SameSite=None --> A[Express 4 API<br/>Render free plan]
  A --> P[(Postgres on Neon)]
  A --> D[(Local disk on the API container<br/>uploaded documents)]
  A -- execSync --> T[tesseract / pdftoppm<br/>run inside the HTTP request]
  A -- fixed host, validated code --> C[Coursera public page]
```

| Part | Today |
|---|---|
| Web | Next.js 14 with React 18. All 34 components are client components. Tailwind 3. Hosted on Vercel. |
| API | Express 4 with hand-written input checks. 6 routers: auth, candidate, documents, issuer, admin, public. |
| Auth | Hand-made JWTs. The access token lives in memory; the refresh token is a 7-day JWT in a cookie. |
| Database | Postgres (Neon) through Prisma 5. 11 tables. Roles and statuses are free-text strings. |
| Files | Written to the API server's own disk (`storage/uploads`). |
| Document analysis | 7 stages run inside the upload request: metadata, a visual fingerprint (dHash), OCR, name and year checks, and the Coursera lookup. |
| "Ledger" | A `CredentialEvent` table, one sequence per institution, hashed with SHA-256. |
| Tests / CI | None. |
| Runtime | Node 20, which reached end of life in April 2026. |

---

## 2. Audit findings

Severity levels:
- **C (critical):** breaks the product's promise, loses data, or is a security hole.
- **H (high):** a real bug or a scaling wall.
- **M (medium):** should be fixed during the rebuild.

### 2.1 Trust and cryptography

| # | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|
| C1 | C | **The hash chain does not chain.** Each entry's hash covers only its own data, not the previous hash. To fake history, someone edits one entry, recomputes its hash and updates the next row's `prevHash`. That is two SQL updates, and the chain still shows "valid". | [hash-chain.ts:57](../apps/api/src/services/hash-chain.ts#L57) | `entryHash = SHA-256(prevHash ‖ seq ‖ data)`. Add a per-institution sequence number (`seq`) and a `hashVersion` column so old rows still verify. |
| C2 | C | **Nothing is signed, and nothing is published outside our database.** Whoever controls the database (us, an attacker, the hosting provider) can rewrite all of history, hashes included. Verifiers have to trust Provenance. | Whole design | Give each institution a signing key, held in a key-management service (KMS). Issue **signed W3C Verifiable Credentials**. Publish signed checkpoints of each log, with an external timestamp. See §3.2. |
| C3 | C | **The UI claims features that do not exist,** and the demo uses real university names. Navbar: "MAINNET // SHA-256". Hero: "RFC-6962", "ECDSA_SECP256R1", "ZERO_KNOWLEDGE_PROOF: ENFORCED", "ECDSA Signature Valid". Footer: "ZERO VENDOR TRUST". The landing page samples use MIT, Stanford and Oxford, and the seed creates "Stanford University" with `registrar@stanford.edu`. In a trust product, false claims are the quickest way to lose a reviewer, and real institution names in a demo are a brand and legal risk. | [Navbar.tsx:40](../apps/web/components/Navbar.tsx#L40), [HeroTerminal.tsx:129-134](../apps/web/components/landing/HeroTerminal.tsx#L129-L134), [HeroTerminal.tsx:301](../apps/web/components/landing/HeroTerminal.tsx#L301), [Footer.tsx:25-30](../apps/web/components/Footer.tsx#L25-L30) | Make the copy honest now. Bring the claims back only when Phase 3 makes them true. Use fictional institutions. |
| H1 | H | **The public verify page does not show whose credential it is.** A valid link proves "someone holds a B.Sc. from X", so anyone can pass off someone else's link. | [public.ts](../apps/api/src/routes/public.ts) `/verify/:id` | Show the holder's name, with the candidate's consent when they share. |

### 2.2 Identity and access

| # | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|
| C4 | C | **Anyone can apply as any institution.** No email address is verified anywhere. There are two registration endpoints with different rules. The one the UI uses, `/auth/register-institution`, does not check that the email domain matches the institution's domain. The other one, `/issuer/register`, does. Admins see only a name and a domain when they decide. | [auth.ts:80](../apps/api/src/routes/auth.ts#L80) and [issuer.ts:21](../apps/api/src/routes/issuer.ts#L21) | Keep one endpoint. Verify the email with a link. Make the institution prove it owns the domain with a **DNS TXT record**. Show this evidence to the admin. |
| H2 | H | **Sessions cannot be revoked.** The refresh token is a 7-day JWT that is never stored. Logout only clears the cookie, and there is no rotation. A stolen token works for 7 days, and banning a user or changing their role does not take effect until it expires. | [auth.ts:229](../apps/api/src/routes/auth.ts#L229), [auth.ts:302](../apps/api/src/routes/auth.ts#L302) | Store sessions in the database and rotate them. Better Auth does this out of the box (§3.1). |
| H3 | H | **Weak passwords and weak brute-force protection.** Passwords need only 6 characters. Login attempts are limited only per IP address (100 per 15 minutes), not per account. Admins have no second factor. | [auth.ts:38](../apps/api/src/routes/auth.ts#L38) | Minimum 10 characters plus a check against known leaked passwords. Throttle per account. Require passkeys or 2FA for institution staff and admins. |
| H4 | H | **The access token is put in a URL** (`?token=`) to load the document preview, so it ends up in logs and browser history. The preview's `frame-ancestors` setting is also hard-coded to `localhost`, so the preview breaks in production. | [queue/[id]/page.tsx:178](../apps/web/app/issuer/queue/[id]/page.tsx#L178), [issuer.ts:151](../apps/api/src/routes/issuer.ts#L151) | Serve page images generated by the worker through short-lived signed storage URLs. |
| H5 | H | **Direct issuance creates accounts nobody can log into.** When an institution issues to a new email, the account gets a random password, and there is no password-reset or invite flow. | [issuer.ts:435](../apps/api/src/routes/issuer.ts#L435) | Send an invite email with a "claim your credential" link. |
| M1 | M | **IP addresses in the security log can be forged.** The log trusts the first `X-Forwarded-For` value, which the client controls. | [security-logger.ts:19](../apps/api/src/services/security-logger.ts#L19) | Use `req.ip`. Express is already configured to trust one proxy. |
| M2 | M | **The seed script hard-codes the admin password** (`AdminPass123!`). If it has ever run against the Neon database, that admin login is live. | [seed.ts:40](../packages/db/src/seed.ts#L40) | Check Neon and rotate the password. Make the seed refuse to run against a non-local database. |

### 2.3 Data, storage and reliability

| # | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|
| C5 | C | **Uploaded documents are written to the API container's own disk.** Render's free plan has no persistent disk, so every deploy or restart deletes them all. It also rules out running two API instances. Identity documents are not encrypted at rest. | [file-storage.ts:88](../apps/api/src/services/file-storage.ts#L88), [render.yaml](../render.yaml) | Move them to a **private S3-compatible bucket**, encrypted, read through signed links that expire after 5 minutes. §3.4 |
| H6 | H | **Approve, issue and revoke are not atomic.** The ledger entry is written in one transaction and the status in another. A double click, or two staff members at once, creates two "verified" entries. A crash between the two writes leaves the ledger saying "verified" while the credential says "pending". "Request verification" has the same race. | [issuer.ts:326](../apps/api/src/routes/issuer.ts#L326), [issuer.ts:480](../apps/api/src/routes/issuer.ts#L480), [issuer.ts:534](../apps/api/src/routes/issuer.ts#L534), [documents.ts:300](../apps/api/src/routes/documents.ts#L300) | One transaction, plus `UPDATE … WHERE status='pending'`, plus a unique index allowing only one pending request per credential. |
| H7 | H | **OCR runs inside the upload request using `execSync`.** That blocks the whole Node process, so while one upload is being read, every other user's request waits. If analysis fails, the rows and file it already created are left behind. | [analysis-pipeline.ts:126](../apps/api/src/services/analysis-pipeline.ts#L126), [pdf-rasterizer.ts:48](../apps/api/src/services/pdf-rasterizer.ts#L48) | Use a background job queue (**pg-boss**, which runs on the same Postgres) with non-blocking `spawn`. The API returns "202 Accepted" and the UI shows progress. |
| M3 | M | **Two code paths will slow down as data grows.** Every upload loads the fingerprint of every document ever uploaded. Every public verify-page view re-checks the institution's entire chain and loads all its events twice. This is fine at 100 documents and slow at 100,000. | [analysis-pipeline.ts:376](../apps/api/src/services/analysis-pipeline.ts#L376), [public.ts:205](../apps/api/src/routes/public.ts#L205) | Compare fingerprints in SQL; add a pgvector `bit_hamming_ops` index when needed. Verify from the last signed checkpoint instead of from the start. |
| M4 | M | **The schema is loose.** Roles and statuses are free text, so a typo becomes a bug. There is no unique constraint on staff membership. There is no retention rule for OCR text or documents, which India's DPDP Act 2023 and the GDPR expect. | [schema.prisma](../packages/db/prisma/schema.prisma) | Use enums and constraints. Add a retention job (§3.4). |

### 2.4 Dependencies and engineering hygiene

| # | Sev | Finding | Fix |
|---|---|---|---|
| C6 | C | **`npm audit` reports 16 vulnerabilities: 4 critical, 7 high.**<br>• Next 14.2.35 has 12 advisories, including request smuggling in rewrites (this app uses rewrites) and XSS.<br>• `node-tesseract-ocr` has a command-injection advisory with **no fix**. The app only uses it as a fallback.<br>• `proxy-addr` allows IP spoofing, and `body-parser` has a denial-of-service bug. | Upgrade Next to 16, Express to 5, multer to 2, and file-type to the latest version. Remove `node-tesseract-ocr`. Upgrade to Node 24 LTS. |
| H8 | H | **No tests, no CI, no lint.** The type check is the only safety net. | Vitest, Supertest and Playwright, run in GitHub Actions, with one Neon database branch per pull request. |
| M5 | M | **The README's live-demo link is dead** (Vercel returns `DEPLOYMENT_NOT_FOUND`). The root `@neon/config` and `@neon/env` packages are not imported anywhere. | Redeploy or remove the link. Remove the unused packages. |
| M6 | M | **Hosting setup.** Web and API run on different sites, which forces `SameSite=None` cookies. Render's free plan sleeps when idle, so the first request after a pause is slow. | Put both under one domain (`app.` and `api.` subdomains). Move the API and worker to a small paid instance. |

### 2.5 UI and mobile

Screenshots:
- [Mobile: issuer and admin screens](audit/mobile-issuer-admin.png)
- [Mobile: public and candidate screens](audit/mobile-public-candidate.png)
- [Desktop, dark theme](audit/desktop-dark.png)
- [Desktop, light theme](audit/desktop-light.png)
- [Dark-mode contrast, close-up](audit/dark-contrast-issuer-review.png)

| # | Sev | Finding | Fix |
|---|---|---|---|
| C7 | C | **The mobile navigation is broken.** There is no menu button. At 390 px, the issuer's "Chain" and Logout, and the admin's "Users", "Audit Log" and Logout, are pushed off the screen and hidden by `overflow-x: clip` ([globals.css:40](../apps/web/app/globals.css#L40)). Institution staff and admins cannot log out on a phone. | Bottom tab bar plus a "More" sheet (§4.3). |
| H9 | H | **Dark-mode text is hard to read.** Pale cards with near-white text appear on the **issuer review signals** (the most important screen), on the "Register Institution" box and on the upload notice. The cause is light-mode colour classes with no dark-mode pair; there are 200+ hard-coded `white`/`black` classes. | Semantic colour tokens defined once for light and dark (§4.1). |
| H10 | H | **Everything renders in the browser.** All 34 components are client components. The public verify and profile pages arrive as empty HTML and fetch their data afterwards. Link previews on WhatsApp, LinkedIn or Slack show generic text, the first paint is slower, and search engines see nothing. | Render the public pages on the server, with per-credential link-preview images. |
| H11 | H | **Hard to tap, read and navigate.**<br>• Each page has 9–19 controls under 32 px tall. Apple's guideline is 44 px; WCAG 2.2's minimum is 24 px.<br>• Much of the text is 10–12 px monospace.<br>• There are almost no ARIA attributes.<br>• Irreversible actions (approve, reject institution) use the browser's native `confirm()`. | Larger tap targets and text, proper dialogs, ARIA and keyboard support (§4.6). |
| M7 | M | **The PDF preview uses an iframe.** On an iPhone it is poor (usually only the first page, with awkward zoom). It also opens untrusted PDFs in reviewers' browsers. | Show page images rendered by the worker, with zoom. |
| M8 | M | **The landing page is heavy and full of jargon.** It has a custom cursor, 3D effects and a marquee. The headline, "MATHEMATICAL TRUTH. ZERO INSTITUTIONAL DOUBT.", does not say who the product is for or what to do next. The marketing footer repeats on every app screen. | Redesign it (§4.4). |

### 2.6 What is good (keep it)

- **The Coursera connector is safe against SSRF** (being tricked into fetching attacker-chosen URLs). It uses a fixed host, a validated code, re-checks every redirect, limits time and response size, caches results, and stores no personal data in plain text.
- **Uploads are checked by their file signature** (magic bytes), not by file name.
- **Forensic signals are worded honestly:** "signal only, not proof of forgery".
- **Ledger writes are locked per institution** (a Postgres advisory lock), so concurrent writes are serialised.
- **The access token stays in memory,** never in localStorage.
- **Self-registration always creates a candidate** (the role is set on the server), and the type check is clean.

---

## 3. Proposed architecture

**Principles:**
1. **Proof must not depend on trusting Provenance.** The institution signs, anyone can check, and the check works even if we are offline.
2. **Few moving parts.** One Postgres. No Redis, Kafka, blockchain or microservices.
3. **Slow work runs in the background,** never inside a web request.
4. **Private by default.** Documents are private. Sharing needs the candidate's consent and uses links that expire.

```mermaid
flowchart LR
  subgraph Users
    W[Web app + PWA<br/>Next.js 16]
    V[Verifiers: browser, QR scan,<br/>employer API]
    WL[Digital wallets<br/>Phase 5: OpenID4VCI / VP]
  end
  subgraph Provenance
    API[API<br/>Express 5 + zod + OpenAPI]
    WK[Worker<br/>pg-boss jobs: OCR, page previews,<br/>signing, emails, checkpoints]
    DB[(Postgres on Neon<br/>+ pgvector)]
    OS[(Private object storage<br/>Neon Object Storage or R2)]
    KMS[[Key management<br/>institution signing keys]]
  end
  PUB[/Public files on CDN:<br/>did.json, status lists,<br/>signed checkpoints/]
  TSA[(External timestamp<br/>RFC 3161)]
  W --> API
  V --> API
  V --> PUB
  WL -.-> API
  API --> DB
  API --> OS
  WK --> DB
  WK --> OS
  WK --> KMS
  WK --> PUB
  WK --> TSA
```

### 3.1 Parts: today vs proposed

| Part | Today | Proposed | Why |
|---|---|---|---|
| Web | Next 14, all client | **Next 16 + React 19.** Server components for public pages, client components only where interactive. **Tailwind 4 + shadcn/ui.** PWA. | Patched security holes, fast public pages, link previews, accessible components. |
| API | Express 4, hand checks | **Express 5** with a **zod** schema on every route and a generated **OpenAPI** spec, which yields a typed client for web and mobile. One folder per area (auth, credentials, issuance, verification, documents, admin). | Consistent validation. Web and mobile cannot drift from the API. |
| Background jobs | none | **Worker process** in the same codebase, using **pg-boss** (a job queue stored in Postgres). | OCR stops freezing the API. Retries. Jobs can be queued atomically with database writes. |
| Auth | hand-made JWT | **Better Auth:** database sessions, email verification, password reset, **passkeys**, 2FA, and **organizations** (each institution with staff roles and invites). Works with Express and Prisma. | Replaces about 700 lines of custom auth code (API routes, middleware and the web auth context) and adds 6 missing features. |
| Database | Postgres/Neon, strings | The same Postgres, plus enums, constraints and the new tables in §3.3. **Neon branches** give every PR and preview its own database. | Data integrity and safe testing. |
| Files | local disk | **Private bucket** (§3.4) | Survives deploys, works with several instances, encrypted. |
| Proof | unlinked SHA-256 rows | **Signed Verifiable Credentials, a properly linked log, public signed checkpoints, and external timestamps** (§3.2) | Real, independently checkable trust. |
| Hosting | Vercel + Render free | Vercel (web), a small paid Render or Fly instance (API + worker in Docker, with tesseract and poppler), and Neon. **One domain.** | No cold starts, no wiped disk, simple cookies. |
| Monitoring | `console.log` | **pino** JSON logs, **Sentry** for errors, an uptime check. | Find problems before users report them. |

### 3.2 The new trust model, step by step

1. **The institution proves it owns its domain.** It adds a DNS TXT record such as `provenance-verify=…` to its domain. We then create a **signing key** for it in a KMS. The private key never leaves the KMS. The public key is published in a `did:web` document. By default we host it; an institution can host it on its own domain for full independence.
2. **The credential is signed.** When the institution issues or approves a credential, the worker builds a **W3C Verifiable Credential 2.0**, using the **Open Badges 3.0** shape for education. This is a small JSON document (holder, institution, title, date, revocation-list position) signed with **Ed25519**.
3. **The event is added to the log.** Each institution's log gets an entry with `entryHash = SHA-256(prevHash ‖ seq ‖ data)` and a signature.
4. **Checkpoints are published.** Every hour (or every N entries), the worker publishes a signed **checkpoint** (log size and latest hash) to a public URL and gets an **RFC 3161 timestamp** from an outside service. After that, nobody, including us, can quietly rewrite history.
5. **Revocation uses a public status list.** Revoking a credential flips one bit in a public **Bitstring Status List**, which is a W3C Recommendation. Verifiers download the whole list, so we never learn which credential they are checking.
6. **Verification.** A verifier opens the link or scans the QR code. The page checks the signature, the institution's key, the status list and the checkpoint, then shows a clear verdict. It also offers the signed JSON for download, so any third-party tool can check it without us.

**Self-uploaded documents** (candidate uploads a PDF and the institution is not yet signing) stay as they are: forensic signals are **hints for the human reviewer, never a verdict**. Only an institution's signature makes a credential "Verified". The UI must keep these two clearly apart.

### 3.3 Data model changes

| Table | Change |
|---|---|
| `User` | `role` becomes an enum. Better Auth adds `session`, `account`, `verification`, `passkey` and `twoFactor`. |
| `Issuer` (rename to `Institution`) | `status` enum. Add `domainVerifiedAt`, `dnsChallenge`, `did`, `logoUrl`, `brandColor`. |
| `IssuerUser` (rename to `Membership`) | `role` enum (owner, admin, reviewer, issuer). Unique on (`issuerId`, `userId`). Add invites. |
| **`IssuerKey`** (new) | `issuerId`, `kmsKeyRef`, `publicKeyMultibase`, `createdAt`, `retiredAt`. Allows key rotation. |
| `Credential` | `status` enum. Add `vc` (the signed JSON), `statusListIndex`, `holderName` (snapshot at issue time), `expiresAt`, `revokedReason`. |
| `CredentialEvent` (rename to `LogEntry`) | Add `seq` (unique per institution), `hashVersion`, `entryHash`, `signature`, `keyId`. **Existing rows keep `hashVersion = 1`**, are verified with the old formula, and are labelled "legacy, unsigned". |
| **`Checkpoint`** (new) | `issuerId`, `size`, `headHash`, `signature`, `tsaToken`, `createdAt`. |
| **`StatusList`** (new) | `issuerId`, `purpose` (revocation), `bits` (compressed), `version`. |
| `Document` | `storageKey` becomes a bucket key. Add `previewKeys[]` and `deleteAfter`. `phash` becomes `bit(64)`. |
| **`ShareLink`** (new) | Candidate-controlled: which credentials, a token, `expiresAt`, `revokedAt`, `viewCount`. |
| `VerificationRequest` | Unique partial index: one `pending` request per credential. |
| `AuditLog` | Insert-only: the API's database role cannot UPDATE or DELETE it. |
| **`Outbox`** (new) | Emails and webhooks to send. The worker sends them, so they are never lost if a request crashes. |

### 3.4 Storage plan

| What | Where | Rules |
|---|---|---|
| Structured data | **Postgres on Neon** | Point-in-time restore, plus a weekly dump to the bucket (adapt `scripts/db-backup.sh`). A Neon branch per PR and preview. |
| Original documents, page previews, generated PDFs | **Private S3-compatible bucket.** Neon Object Storage is private by default and branches together with the database; Cloudflare R2 charges no fees for downloads. Either works. | Keys like `docs/{userId}/{uuid}`. Never public. Read through **5-minute signed URLs**. Encrypted at rest by the provider; optionally also encrypt originals in the app. |
| Public verification files (`did.json`, status lists, checkpoints) | CDN (Vercel or a public R2 bucket) | Immutable versions, cached. |
| Retention | Worker job | Delete originals 90 days after the decision unless the candidate keeps them. Delete OCR text after analysis. Keep audit logs for 1 year. Export or delete on request (DPDP Act / GDPR). |

### 3.5 Security baseline checklist

- **Every input** is validated with zod. Use `helmet`, a strict CSP on the web app, a single allowed CORS origin, and same-site cookies.
- **Rate limits** apply per IP and per account, stored in Postgres so they hold across several API instances.
- **Untrusted files:**
  - Keep the file-signature check and size limits.
  - Render PDFs to images in the worker, with time and memory limits.
  - Never show the original file inline to reviewers.
- **Secrets** live in the hosting platform's environment variables. Signing keys live only in the KMS. Rotate the JWT secrets and seed passwords now.
- **Admins and institution staff** must use a passkey or TOTP. Every admin action is recorded in the audit log, and irreversible ones need a typed confirmation.
- **Continuous checks:** Renovate or Dependabot, plus `npm audit` and Playwright smoke tests in CI.
- **Privacy:** a record of every share, data export and account deletion.

---

## 4. UI and UX plan

### 4.1 Visual direction

**Calm, official and readable,** like a passport or a bank statement, not a hacker terminal. Trust products win on clarity.
- **Type:**
  - A readable sans-serif (Inter or Geist) for the UI.
  - **16 px body text and inputs;** iPhones zoom into inputs smaller than 16 px.
  - Monospace only for hashes and IDs.
- **Colour:**
  - A neutral base with one brand colour.
  - **Semantic status colours:** Verified (green), Pending (blue), Needs review (amber), Revoked or failed (red). Each is defined once as a CSS variable with light and dark values.
  - No raw `bg-white` or `text-white` in pages.
- **Motion:** subtle, and off when the user asks for reduced motion. Remove the custom cursor.
- **Words:** "Verified by State University on 1 Jun 2024", not "SHA-256 ledger block #3 cryptographically valid".
- **Spec file:** write these rules into `DESIGN.md` so every page follows them.

### 4.2 Design system

Use **Tailwind 4 + shadcn/ui**: accessible components built on Radix, copied into the repo so we can restyle them.

Components to build:

| Group | Components |
|---|---|
| Forms | Button, Input, Select, Textarea, FileDrop (with a camera option) |
| Content and status | Card, StatusBadge, VerdictBanner, Timeline (credential history), EmptyState, Skeleton |
| Navigation | Stepper, Tabs |
| Overlays | AlertDialog (replaces `confirm()`), Sheet (mobile menus), Toast |
| Data | DataTable that turns into a card list on phones |
| QR | QR display and QR scanner |

### 4.3 Navigation for each role

| Role | Desktop | Phone |
|---|---|---|
| Visitor | Top bar: logo, Verify, For institutions, Sign in | Same, with a menu sheet |
| Candidate | Top bar | **Bottom tabs:** Credentials · Add · Share · Profile |
| Institution staff | **Left sidebar:** Queue, Issue, Roster, Ledger, Team, Settings | **Bottom tabs:** Queue · Issue · Roster · More (More holds Ledger, Team, Settings, Log out) |
| Admin | Left sidebar: Institutions, Users, Security, Health | Bottom tabs plus More |

No marketing footer inside the app.

### 4.4 Key screens to redesign

| Screen | Problem today | New design |
|---|---|---|
| **Public verify** (the most important page) | Client-rendered. No holder name. Jargon. | **Big verdict** (Valid / Revoked / Cannot verify / Claim not verified) with colour, icon and words. Shows the holder, credential, institution (with a "domain verified" badge) and dates. An expandable **"How we checked"** section: signature ✓, not revoked ✓, in public log ✓, timestamped ✓. Download the signed JSON. Rendered on the server, with a link-preview image showing the verdict. |
| **Issuer review** | Iframe PDF, unreadable signal cards in dark mode, `confirm()` | **Desktop:** document pages on the left (zoomable images), facts, signals, connector result and the decision on the right. **Phone:** tabs (Document / Details / Signals) with a sticky **Approve / Reject** bar. A reason is required to reject. Keyboard shortcuts: J/K to move between requests, A to approve. |
| **Add credential** (candidate) | One long form, and the analysis blocks the screen | **3 steps:** upload or **take a photo** → confirm details (pre-filled from OCR) → request verification. Analysis progress shows while the worker runs. If the institution is not on Provenance, an **"Invite your registrar"** step offers ready-to-send text. |
| **Credential detail** (candidate) | Does not exist | Status timeline, plus Share: copy link, QR, LinkedIn, PDF, Wallet. Visibility toggle. |
| **Issue** (institution) | Single form only | Single form plus **bulk CSV upload**, with a preview and row-level errors. |
| **Institution applications** (admin) | Name and domain only, `confirm()` | Evidence card: email verified, DNS verified, domain age. Approve or reject with a reason. |
| **Landing** | Heavy, jargon, fake claims | One hero (what it is, who it is for, the next step), a live "verify a sample" box, how it works in 3 steps, sections for the 3 audiences, an honest security section, and an FAQ. Target under 150 KB of JavaScript. |

### 4.5 Mobile plan

1. **Responsive, done properly** (Phase 2):
   - Design for 360–430 px first.
   - 44 px tap targets.
   - Bottom navigation and sticky primary actions.
   - Correct `inputmode` and `autocomplete` on fields.
   - **Camera capture** for uploads (`<input capture>`).
   - The **Web Share API** for sharing.
   - A **"Scan QR to verify"** page that uses the camera.
2. **Installable app (PWA)** (Phase 2):
   - A manifest and icons, so people can install it from the browser.
   - A service worker, so a candidate's own credentials and the verify-page shell work offline.
   - Web push. On iPhone this works only after the user adds the app to the home screen (iOS 16.4+).
3. **Native app, only if needed** (Phase 5):
   - Build it with **Expo (React Native)**, reusing the typed API client.
   - Reasons to build one: reliable push notifications, wallet features, an App Store presence.
   - **Better first:** work with existing digital wallets instead of building our own.
     - **OpenID4VCI** (final 2025) issues credentials into wallets.
     - **OpenID4VP** (final 2025) and the browser **Digital Credentials API** (Chrome 141+, Safari 26) present them.

### 4.6 Accessibility and speed targets

- **Accessibility, WCAG 2.2 AA:**
  - Contrast of at least 4.5:1.
  - Visible focus.
  - Labelled fields.
  - `aria-live` for changing status.
  - Everything usable by keyboard.
- **Speed:**
  - Largest content visible within 2.5 s on a mid-range Android phone over 4G.
  - Public pages under 150 KB of JavaScript.
  - Layout shift under 0.1.
- **CI:** Playwright plus axe checks at 390 px and 1440 px, in both themes.

---

## 5. New features, by priority

Effort: **S** = a few days, **M** = 1–2 weeks, **L** = 2+ weeks.

| # | Feature | Who it helps | Why | Effort | Phase |
|---|---|---|---|---|---|
| **Must have** | | | | | |
| 1 | **Signed, portable credentials:** VC 2.0 / Open Badges 3.0, public keys, revocation list | Everyone | Makes the core promise true. Verifiable without us. | L | 3 |
| 2 | **Institution onboarding:** DNS domain proof, staff invites and roles, 2FA | Institutions, admins | Stops fake institutions. Teams can work together. | M | 1 |
| 3 | **Email notifications:** request received, decision, revoked, invite | All | Today nobody knows when something happens. | S | 1 |
| 4 | **Holder name on the verify page + candidate share links** (expiring, revocable, view count) | Candidates, employers | Closes the link-sharing loophole. Puts the candidate in control. | S–M | 2 |
| 5 | **Bulk issuance (CSV) + credential templates** | Registrars | Institutions issue hundreds of credentials at once. | M | 4 |
| 6 | **"Verify anything" for employers:** paste a link, scan a QR, or drop a PDF and we find and check the embedded proof | Employers, HR | The employer is who pays for trust. | M | 4 |
| 7 | **Verifiable PDF:** a signed PDF with a QR code and the signed credential embedded | Candidates | The PDF itself can be checked offline. | M | 3 |
| **Should have** | | | | | |
| 8 | **Add to LinkedIn** (pre-filled certification with the verify link) + **Apple / Google Wallet pass** with a QR code | Candidates | Credentials get used where people actually look. | S–M | 4 |
| 9 | **Public institution directory:** verified domain, keys, log checkpoints | Employers | Lets anyone see that an institution is real. | S | 3 |
| 10 | **Institution dashboard:** queue age, verification counts | Institutions | Turnaround time and value. | S | 4 |
| 11 | **More connectors:** Credly and Accredible badge URLs; **DigiLocker / NAD** (India, with candidate consent) | Candidates in India, employers | Verification without the institution having to join. | M–L | 4 |
| 12 | **Verification API, webhooks and API keys** for applicant-tracking systems and background-check firms | Employers | Revenue path. | M | 4 |
| 13 | **Privacy centre:** download my data, delete my account, consent history | Candidates | Legal (DPDP Act / GDPR) and trust. | S | 4 |
| **Could have** | | | | | |
| 14 | **AI-assisted form filling** from the uploaded certificate (pre-fill only, never a verdict) | Candidates | Faster, fewer typos. | S–M | 4 |
| 15 | **Wallet interoperability:** OpenID4VCI issuance, OpenID4VP and Digital Credentials API presentation | Candidates | Credentials live in the phone's wallet. | L | 5 |
| 16 | **Selective disclosure** (show the degree, hide the grades) using SD-JWT VC | Candidates | Privacy. | L | 5 |
| 17 | **More languages** (Hindi and others) | All | Reach. | M | 5 |
| 18 | **Native app** (Expo) | Candidates | Only if the PWA is not enough. | L | 5 |

**Do not build:**
- **A blockchain or NFTs.** They cost money, make personal data impossible to delete, and add nothing over signed, timestamped checkpoints.
- **"AI says this certificate is fake" verdicts.** They carry legal risk, and research shows they are hard to explain. Keep forensics as hints for humans.
- **Microservices or Kubernetes.** One API and one worker is enough for a long time.

---

## 6. Roadmap

Estimates assume one developer working with AI help, and are rough.

### Phase 0: urgent fixes — code done 2026-12-19 (branch `phase-0-urgent-fixes`, not committed)
- [x] **Navigation:** phone menu with every role link and Logout (C7).
- [x] **Dark-mode contrast:** signal cards and notices fixed with overrides (H9). Proper tokens come in Phase 2.
- [x] **Honest copy:** false crypto claims, fake SLAs, "LEDGER_VERIFIED" for any dropped file and real university names removed from the landing page, admin page, forms, seed and scripts (C3).
- [x] **Atomic approve / reject / issue / revoke / request:** every state change is a conditional `updateMany` inside one transaction; a revoked credential can never return to pending (H6). Admin approve/reject of institutions also only acts on `pending`.
- [x] **Hash chain v2:** per-issuer `seq`, and the hash covers version, seq, prevHash, issuer, credential, event type and actor. Downgrade to v1 and unknown versions are rejected. There are 8 unit tests, and the seed writes hashes the verifier accepts (C1).
- [x] **Registration:** one endpoint. The staff email must be exactly on the institution domain, public email providers are refused, and a race returns 409 (C4, part 1).
- [x] **Document preview:** loaded with the Bearer header into a blob. Only PDF/PNG/JPEG/WebP are rendered; anything else (for example HTML) is refused (H4).
- [x] **Seed and scripts:** the seed refuses remote DBs; `create-admin` and `create-issuer` print no passwords; the `create-issuer` staff-link overwrite bug is fixed; `db-backup.sh` keeps `sslmode` (M2).
- [x] **Smaller fixes found by the reviews:** async `execFile` for OCR and PDF rendering (no shell); issue dates validated before any write; direct issuance provisions the candidate inside the transaction and refuses staff emails; `/u` and `/verify` send `X-Robots-Tag: noindex`; public verify ignores unapproved issuers; Origin check on `/auth/refresh` and `/auth/logout`; Coursera connector only matches exact names and no longer logs certificate codes; duplicate institution invites reused.
- [x] **README:** dead demo link removed (M5).
- [x] **Phase 0b: dependency upgrades** (branch `phase-0b-upgrades`): Next 16.5 + React 19.3, Express 5.3, multer 2.5, sharp 0.35, file-type 22, bcrypt 6, Node 24 images. `npm audit` reports 0 vulnerabilities. Checked against production builds and a scratch Postgres. The Docker images have not been built yet.
- [ ] **Seed accounts:** any shared database that was ever seeded holds demo accounts with the public seed passwords. Delete or rotate them before real use.

**Deliberately not done:** a partial unique index on pending `VerificationRequest`. Prisma cannot describe it in `schema.prisma`, so `migrate dev` would try to drop it; the conditional updates already block the race. The pending-only migration check (`lock_timeout`, `CHECK` constraints) is in. **Deploy note:** while the migration runs, an old API instance that inserts a chain event without `seq` fails, so deploy the API right after migrating.

**Done when:** an issuer can log out on a phone ✔; a test proves that editing one entry breaks verification ✔; `npm audit` shows no critical findings ✔.

### Phase 1: foundations (1–2 weeks) — in progress on `phase-1-foundations`
- [x] **Tests and CI:** API integration tests against a real Postgres (node:test) and GitHub Actions: build, typecheck, tests, migration drift check, audit and Docker image builds. CI uses a throwaway Postgres container, so it needs no Neon account or secrets.
- [x] **Validation:** a zod schema on every route that accepts a body, and the whole environment is validated at startup.
- [x] **Accounts:** email confirmation, password reset, claim links for candidates who were issued a credential, server-side sessions, per-account sign-in throttling. Built on the existing auth instead of Better Auth: it needed no password migration and no rewrite of every protected route. Revisit when adding passkeys / 2FA.
- [x] **Staff security:** staff and admins must finish signing in with a passkey (or a single-use recovery code). Owners invite and remove colleagues; removing and re-inviting someone also resets their lost passkeys. `npm run admin:create` resets an admin's.
- [x] **Domain squatting:** an unproved application no longer reserves a domain.
- [x] **Domain proof:** a unique DNS TXT record (`_provenance.<domain>`), required before an admin can approve. Checked once, not re-checked later. It proves control of a domain, not that the institution is genuine, so the admin review still matters.
- [x] **Storage:** any S3-compatible bucket when `S3_BUCKET` is set, a local folder otherwise. Files are only read through the API after an access check, so there are no signed links to leak.
- [x] **Background analysis:** non-blocking, with three tries, crash recovery and clean shutdown. The `Document` table is the queue and the API process is the worker. This replaces pg-boss, which polls all the time and would keep Neon awake. Move it to its own process when analysis load slows the API down.
- [x] **Email retries:** three tries, in memory. An email still being retried when the process stops is lost; the user can ask for another.
- [x] **Preview images:** the first 10 pages of a PDF are shown as images, with zoom and a download. The iframe is only a fallback for PDFs that cannot be rendered or were uploaded earlier.
- [x] **API docs:** `GET /openapi.json`, generated from the real routes, guards and zod schemas. A test fails if a route is missing or its guard is wrong. Response bodies are not described yet.
- [x] **Schema:** enums, one institution per account, checks, and a hash chain whose entries cannot be deleted. `DOCUMENT_RETENTION_DAYS` deletes uploaded files that long after the decision; document text is no longer stored. Deleting a whole account comes with the privacy centre (Phase 4).
- [x] **Observability:** pino JSON logs with a request id, and optional Sentry for the API and the browser with all personal data switched off.

**Done when:** uploads survive a redeploy; one slow OCR does not slow other users; CI is green on every PR.

### Phase 2: UI rebuild, mobile and PWA (2–3 weeks)
- [x] **Upgrade:** Tailwind 4. (Next 16 and React 19 already landed in Phase 0.)
- [x] **Design system:** [`DESIGN.md`](../DESIGN.md), tokens in `globals.css` and our own kit in `components/register` instead of shadcn/ui.
- [x] **App shells:** each role's links run down the side on a wide screen and along the bottom on a phone or tablet, with the rest behind More.
- [x] **Public pages:** the check page and public profile arrive with the answer already in them, never cached, and return a real 404 when there is nothing. If the web server cannot reach the API, the browser asks instead. Link-preview images are done. A card names a degree only once it is confirmed, and never states the answer, because apps keep old cards. The check page shows the holder's name if they turn it on. The name comes from the institution, never from the graduate's own profile, and the chain keeps only a salted hash of it so it can be erased.
- [x] **Redesigned screens:** landing, check pages, and every sign-in, graduate, institution and admin screen, in light and dark. Built with CSS modules in `components/register`, not shadcn/ui.
- [x] **Mobile features:** camera upload (location removed), QR scanner, sharing, install, an offline page and push notifications. Graduates get an email for every decision, and a notification on each device they turn on. A refusal or withdrawal is not named on the lock screen. Staff get at most one email a day about waiting requests.
- [x] **Quality checks:** `npm run test:a11y -w apps/web` opens every page as each kind of user, at 390 px and 1440 px, in both themes, and fails on any axe finding, on sideways scrolling, or if a new page is left out. It runs in CI. It does not replace a test with a real screen reader.

**Done when:** every core flow works one-handed on a 390 px phone; axe finds no serious issues; the verify link shows a proper preview on WhatsApp and LinkedIn.

### Phase 3: real cryptographic trust (2–3 weeks)
- [x] **Signing keys:** each institution has its own Ed25519 key, derived from `SIGNING_KEY`, and its public key is served at `/institutions/<id>/did.json` (`did:web`). `SIGNING_KEY` can be replaced: old keys in `OLD_SIGNING_KEYS` stay published, so older copies still check out, and a leaked one can be dropped once every record is signed again ([steps](REPLACE-SIGNING-KEY.md)). Changing the site address still breaks downloaded copies.
- [ ] **Key vault (KMS):** keys that never leave a hardware service, and replacing one institution's key alone. Needs a paid cloud account.
- [x] **Signed credentials:** a graduate can download a confirmed degree as an Open Badges 3.0 / VC 2.0 file, signed with `eddsa-rdfc-2022` at that moment and only if it still matches the record. A test checks it with the Digital Credentials Consortium's library, given only a saved public key. The file points to the institution's withdrawal list.
- [x] **Revocation:** each institution has a signed Bitstring Status List at `/institutions/<id>/withdrawn.json`, cached for five minutes and valid for a day. It covers every signed copy, so nobody learns which one a checker asked about. The hash chain decides as well as the row, so editing the row cannot undo a withdrawal.
- [x] **Checkpoints:** every hour, each record that changed gets a signed summary (entry count and latest fingerprint) at `/institutions/<id>/checkpoints.json`, with an RFC 3161 timestamp from `TIMESTAMP_URL`. Every check compares the record with all of them, so a record rebuilt from scratch, or with its newest entries deleted, shows as rewritten and raises an alert. Each summary also holds the root of a Merkle tree (RFC 9162) over the entries, so one entry can be proved to be inside it without showing the others.
- [x] **Verify page:** a "How we checked" panel lists each check and who did it. The visitor's own browser redoes the fingerprint, the Merkle proof and the signature, and a mismatch replaces the verdict. The institution's domain, the timestamp and the whole-record check are still done by the API, and the page says so.
- [x] **Public institution directory:** `/institutions` lists approved institutions with search, and each has a page with its proved web address, public key, latest summary and public files. It says so if the record no longer matches.
- [x] **Verifiable PDF:** a graduate can download a confirmed degree as a one-page A4 certificate, made in their browser (`apps/web/lib/certificate.ts`). It has the degree's seal, a QR code to the check page, and the signed Open Badges file attached. The page itself is not signed (that needs a PAdES certificate), and it says not to rely on the print. Latin, Greek and Cyrillic names only.
- [x] **Bring back honest crypto claims** in the UI, because now they are true. On the homepage a visitor plays a dishonest Provenance, one step at a time, and the real checks answer. `/how-it-works` covers the steps, what is public, where trust is still needed, and commands that check a summary's timestamp without us.

**Done when:** a credential downloaded today can be verified by an independent tool with Provenance switched off; revoking shows up for verifiers within one cache period.

### Phase 4: growth features (3–4 weeks)
- [x] **Issuing at scale:** an institution issues up to 500 degrees from one CSV file at `/issuer/issue/many`. It sees every line first, a file with any problem records nothing, and lines already on the record are left out, so sending a file twice is safe. The template is an empty CSV. Saved degree templates were left out, because the file already carries the title and date.
- [x] **For employers:** a verification API with keys an account can create and remove (`POST /v1/checks`, `/keys`), and a page that explains it (`/employers`).
- [x] **Check a PDF:** drop a downloaded certificate or signed copy on `/verify`. The browser reads it, checks its signature and shows today's answer.
- [x] **Withdrawal alerts:** a signed message to a company's own server when a confirmed degree it checked is withdrawn (`/alerts`, Standard Webhooks format).
- [x] **LinkedIn:** each confirmed degree has "Add to LinkedIn", which opens LinkedIn's own form with the title, institution, date and check page filled in.
- [ ] **Wallet passes.** Google is built and needs an issuer account to turn on. Apple needs a paid developer account and is not started.
- [x] **Connectors:** Credly, Accredible and DigiLocker. DigiLocker needs a partner account and has only been tested against a stand-in. See `docs/ISSUER-CONNECTORS.md`.
- [x] **Privacy centre:** at `/dashboard/privacy` a graduate downloads their data and files, turns off decision emails, erases their recorded name, sees how many companies keep a note of checking them, and deletes the account. Recorded degrees stay, without a name. `/privacy` says what is kept and what can't be deleted.
- [x] **Institution dashboard:** `/issuer/overview` shows how many requests wait and for how long, the typical time to answer, totals, and degrees added in each of the past 12 months. How often a degree is checked is left out, because nobody's visits to check pages are kept.
- [x] **AI form pre-fill** with Google's Gemini. Needs `GEMINI_API_KEY`. No real document has been read yet.

### Phase 5: wallets and native (later, if demand exists)
- [ ] **Wallets:** OpenID4VCI issuance and OpenID4VP / Digital Credentials API presentation.
- [x] **Selective disclosure** (SD-JWT VC), as a link that shows only the facts the graduate picked.
- [x] **Hindi** for the public pages (home, check, how it works, privacy) at `/hi/…`, and Hindi names on the PDF certificate. Account, institution and employer pages are still in English only. A Hindi speaker should read the wording before it goes live.
- [ ] **Expo app.**

---

## 7. Decisions needed from you

| # | Question | Recommended default |
|---|---|---|
| 1 | Is this a **portfolio project** or a **real product** with real institutions? | Real-product architecture, built in phases so every phase is also a portfolio milestone. |
| 2 | **Target market:** India first (DigiLocker, NAD, APAAR, DPDP Act) or global? | Global standards (VC / Open Badges), with India connectors in Phase 4. |
| 3 | **Hosting budget:** stay free (cold starts, no persistent disk) or a small paid tier? | A small paid tier for the API, worker and database (a pg-boss worker keeps Neon awake; Vercel Hobby forbids commercial use). |
| 4 | **Visual direction:** calm and official, or keep the dark "terminal" brand? | Calm and official, with dark mode as an option. |
| 5 | **Mobile:** PWA first, or a native app now? | PWA first. Native only if push or wallet needs prove it. |
| 6 | **Auth:** adopt Better Auth, or extend the current custom JWT code? | Decided in Phase 1: extended the current code. |

---

## 8. Quality bar: "1000x better" made measurable

"1000x better" cannot be measured, so it cannot be promised or proven. What can be measured is below. Each target is set to beat the credential products people use today (Credly, Accredible, Parchment, DigiLocker) on what a user actually feels, and each is checked in CI or by a monitor.

| Dimension | Typical today | Provenance target | How it is checked |
|---|---|---|---|
| Time for an employer to verify | Email the registrar, days to weeks | Under 3 s from link or QR to verdict | Synthetic check on `/verify` |
| Trust you can check yourself | "Trust our badge" | Anyone can re-verify the signature and chain offline with an open-source CLI (Phase 3) | CLI test in CI |
| Honesty | Marketing claims | Every claim on the site maps to a test or doc | Copy review gate |
| Accessibility | Often fails AA | WCAG 2.2 AA, 320 px reflow, keyboard-only flows | axe in CI plus a manual pass each release |
| Speed on a mid-range Android | 3–6 s LCP | LCP ≤ 2.0 s, INP ≤ 200 ms, CLS ≤ 0.05, ≤ 150 KB JS (brotli) on public pages | Lighthouse CI budgets |
| Availability | Unstated | 99.9 % for verify (about 43 min of downtime a month), 99.5 % for the dashboards | Uptime monitor and an error budget |
| Security | Varies | OWASP ASVS L2, passkeys/2FA for staff, signed keys in KMS, no PII in the chain | ASVS checklist, dependency scan, yearly external test |
| Privacy | Public profiles indexed | Holder-controlled share links, noindex by default, DPDP/GDPR deletion | Tests on deletion and share expiry |
| Data safety | Unstated | Point-in-time restore, a monthly restore drill, RPO ≤ 5 min | Drill log |

**Why "WhatsApp/Instagram-grade" is the wrong target, and what to aim for instead:**
- **Scale:** WhatsApp serves billions of users through global data centres, run by large SRE teams with years of tooling. A credential verifier for institutions sees thousands to low millions of verifications a month, which one well-built region plus a CDN handles. Building for billions would add cost and failure modes and no user benefit.
- **The bar that matters:** the qualities that make those apps feel "production-grade" all transfer: always up, fast on bad networks, never loses data, secure by default, polished on a phone. Those are the targets in the table above.
- **App stores:** a store app is not needed to be best-in-class here. Verifiers click a link or scan a QR code, so the web wins. A PWA covers candidates. Expo / store apps come in Phase 5, only if wallet or push needs prove them.

The full reviewer reports (product, security, architecture, UI/UX with a proposed design system called "Archival Precision") are in `docs/audit/reviews/`. Their corrections to this plan are folded in above. The open corrections are:
- **Hosting:** Neon Object Storage is not offered in the Render region (`oregon`), so use Cloudflare R2 or move the region. A pg-boss worker keeps Neon compute awake, so it exceeds the free tier. Vercel Hobby forbids commercial use.
- **Signing keys:** GCP KMS lacks Ed25519. Use AWS KMS, or envelope-encrypted per-issuer keys.
- **Bitstring Status List:** needs random index allocation and a minimum size of 16 KB.
- **Retention:** keep OCR text until the review decision, not just until analysis ends, and never put PII inside immutable chain entries.
- **Migrations:** use expand-and-contract, separate `directUrl` from the pooled URL, and drain gracefully on SIGTERM.

## 9. Sources

- W3C, VC 2.0 family is a Recommendation (2025): https://www.w3.org/news/2025/the-verifiable-credentials-2-0-family-of-specifications-is-now-a-w3c-recommendation
- W3C Bitstring Status List: https://www.w3.org/TR/vc-status-list/
- W3C VC Data Model 2.0: https://www.w3.org/TR/vc-data-model/
- 1EdTech Open Badges 3.0: https://www.1edtech.org/standards/open-badges
- W3C CCG minutes on OB 3.0 and employer adoption (Feb 2026): https://lists.w3.org/Archives/Public/public-credentials/2026Feb/0299.html
- OpenID4VCI 1.0 (final): https://openid.net/specs/openid-4-verifiable-credential-issuance-1_0.html
- OpenID4VP 1.0 (final): https://openid.net/specs/openid-4-verifiable-presentations-1_0.html
- OpenID4VC High Assurance Interoperability Profile: https://openid.net/specs/openid4vc-high-assurance-interoperability-profile-1_0-final.html
- Chrome, Digital Credentials API shipped: https://developer.chrome.com/blog/digital-credentials-api-shipped
- Chrome 155, DC API issuance: https://developer.chrome.com/blog/digital-credentials-api-issuance?hl=en
- Digital Credentials API support overview: https://www.corbado.com/blog/digital-credentials-api
- Rekor v2 / tile-based transparency logs (example of the checkpoint pattern): https://docs.nvidia.com/aicr/latest/contributor-guide/rekor-v-2-signing
- Next.js 16: https://nextjs.org/blog/next-16
- Next.js 16 upgrade guide: https://nextjs.org/docs/app/building-your-application/upgrading/version-16
- pgvector Hamming distance on bit vectors: https://supabase.com/blog/pgvector-0-7-0
- pg-boss: https://github.com/timgit/pg-boss
- Postgres job queues compared: https://encore.dev/articles/postgres-job-queue-skip-locked
- Better Auth passkeys: https://better-auth.com/docs/plugins/passkey
- Neon Object Storage: https://neon.com/docs/storage/overview
- Neon S3 compatibility: https://neon.com/docs/storage/s3-compatibility
- Fake degrees and AI (UNESCO discussion, July 2026): https://www.insidehighered.com/index%2Ephp/news/global/2026/07/10/global-cooperation-needed-tackle-disease-fake-degrees
- AACRAO, credential fraud continuum: https://www.aacrao.org/news/the-credential-fraud-continuum/
- NAD / DigiLocker: https://nad.digilocker.gov.in/
- DigiLocker partner API spec: https://img1.digitallocker.gov.in/assets/img/Digital%20Locker%20Authorized%20Partner%20API%20Specification%20v1.11.pdf
- PWA on iOS (web push from 16.4): https://www.magicbell.com/blog/pwa-vs-native-app-when-to-build-installable-progressive-web-app
- Google Wallet generic passes: https://developers.google.com/wallet/generic
- Apple Wallet: https://developer.apple.com/wallet/get-started
- LinkedIn Add to Profile: https://addtoprofile.linkedin.com
