# Provenance — Design Direction & `DESIGN.md` Specification

> **Constraint note:** Verified solely via read-only file inspection across `apps/web`, `apps/api/src/services/hash-chain.ts`, `apps/api/src/routes/public.ts`, `apps/api/src/routes/issuer.ts`, `packages/db/prisma/schema.prisma`, `packages/db/src/seed.ts`, [ARCHITECTURE-PLAN.md](docs/ARCHITECTURE-PLAN.md), and all five screenshots in `docs/audit/`. No commands were run and no files were modified.

---

## 0. Code vs. Audit Plan Drift (Verified Findings)

The screenshots in `docs/audit/` reflect an earlier commit than the current working tree. Several Phase 0 fixes already landed; several remaining defects are missed by [ARCHITECTURE-PLAN.md](docs/ARCHITECTURE-PLAN.md).

### Already fixed in working tree (plan text is stale)
- **Mobile hamburger menu exists:** [Navbar.tsx:136-196](apps/web/components/Navbar.tsx#L136-L196) already ships a `lg:hidden` menu button and `#mobile-menu` containing all role links and `Logout` (plan C7).
- **Hash chain v2 exists:** [schema.prisma:153-160](packages/db/prisma/schema.prisma#L153-L160) and [hash-chain.ts:38-115](apps/api/src/services/hash-chain.ts#L38-L115) already implement `seq`, `prevHash`, `hashVersion = 2`, and `@@unique([issuerId, seq])` (plan C1).
- **Token removed from preview URL:** [queue/[id]/page.tsx:96-116](apps/web/app/issuer/queue/%5Bid%5D/page.tsx#L96-L116) fetches the document via `Authorization: Bearer` into a `blob:` URL (plan H4; the `<iframe>` itself remains broken on iOS).
- **Partial copy cleanup:** [Navbar.tsx:73](apps/web/components/Navbar.tsx#L73) reads `SHA-256 hash chain` (not `MAINNET // SHA-256`); [Footer.tsx:25-31](apps/web/components/Footer.tsx#L25-L31) reads `SHA-256 • HASH CHAIN • INSTITUTION-CONFIRMED` (not `ZERO VENDOR TRUST`); [HeroTerminal.tsx:17-42](apps/web/components/landing/HeroTerminal.tsx#L17-L42) uses fictional `Northbridge`, `Westmere`, and `Ashcombe` presets; [seed.ts:43-60](packages/db/src/seed.ts#L43-L60) adds `assertLocalDatabase` and renames the seeded university to `Westmere University` (though variable names `stanfordIssuer` and cert number `STAN-2023-MS-402` remain at [seed.ts:478](packages/db/src/seed.ts#L478)).

### Verified live defects missed or under-reported by the plan
1. **Unresolved false claims & real university names in landing components:**
   - [ExplodedCredential.tsx](apps/web/components/landing/ExplodedCredential.tsx): still displays `"Massachusetts Institute of Technology"` (`L42, L412`), `"did:provenance:inst_mit_4419"` (`L59, L441`), `"registry.provenance.network/mit/rev#412"` (`L61`), `"President & Provost Dual Key Signoff"` (`L46`), `"Zero-Knowledge Selective Disclosure Ready"` (`L63`), `"99.8% Lexical and Coordinate Match"` (`L76`), `"Monotype Garamond (100% Vector Parity)"` (`L77`), `"SIG_VALID"` (`L433`), `"FERPA PRIVACY SHIELD: ACTIVE"` (`L446`).
   - [TamperEngine.tsx](apps/web/components/landing/TamperEngine.tsx): `"Dissertation: High-Velocity ZK Proofs"` (`L138`), `"Database rejected verification request"` (`L221`), emoji `🚨 CHAIN BROKEN` (`L67`).
   - [TelemetryGrid.tsx:47](apps/web/components/landing/TelemetryGrid.tsx#L47): `"METRICS_REFRESH: REALTIME // SLA: 99.99%"`.
   - [HeroTerminal.tsx:69-82, L232](apps/web/components/landing/HeroTerminal.tsx#L69-L82): dropping *any* local PDF unconditionally displays `LEDGER_VERIFIED`, and [HeroTerminal.tsx:93](apps/web/components/landing/HeroTerminal.tsx#L93) fakes compute latency with `0.6 + Math.random() * 0.4`.
   - Leftover placeholders: `e.g. stanford.edu` and `e.g. registrar@stanford.edu` ([register/institution/page.tsx:141, L156](apps/web/app/register/institution/page.tsx#L141)), `STAN-2023-CS-099` ([issuer/issue/page.tsx:201](apps/web/app/issuer/issue/page.tsx#L201)), `Acme University` ([dashboard/upload/page.tsx:208](apps/web/app/dashboard/upload/page.tsx#L208)).
2. **Dark-mode CSS patch gaps (verified in [globals.css:269-305](apps/web/app/globals.css#L269-L305) and screenshots):**
   - `dark-contrast-issuer-review.png` confirms compositing `bg-amber-50/50` and `bg-blue-50/50` over dark obsidian yielded pale khaki/steel cards with low-contrast white text and near-invisible italic disclaimers.
   - `admin/users/page.tsx:140` uses `bg-purple-50 text-purple-700 border-purple-200` — zero dark-mode rule exists in `globals.css`.
   - `register/page.tsx:56-63` pairs `bg-blue-50/70` with `text-accent` (`#1E5F74`); even after the dark override, `#1E5F74` on a dark blue tint fails AA contrast (~2.5:1).
   - [ThemeToggle.tsx:31](apps/web/components/ThemeToggle.tsx#L31) uses `light:` utility classes — Tailwind has no `light:` variant in [tailwind.config.ts](apps/web/tailwind.config.ts), so those rules are dead code.
   - `.qr-container` ([globals.css:302-305](apps/web/app/globals.css#L302-L305)) is never applied in [verify/[id]/page.tsx:375](apps/web/app/verify/%5Bid%5D/page.tsx#L375) (rendered a blank white broken-image box in `desktop-dark.png`).
3. **Typography mismatch in live config:** [layout.tsx:89](apps/web/app/layout.tsx#L89) applies `font-sans`, but [tailwind.config.ts:44-47](apps/web/tailwind.config.ts#L44-L47) defines only `display` (`--font-space`) and `mono` (`--font-mono`). Body text and inputs silently fall back to OS defaults while headings use Space Grotesk and micro-chrome uses JetBrains Mono.
4. **Dead / buggy config & components:**
   - [next.config.mjs:19](apps/web/next.config.mjs#L19) sends `Permissions-Policy: camera=()`, which blocks the QR scanner and camera capture planned in §4.5.
   - [ThemeContext.tsx:26](apps/web/context/ThemeContext.tsx#L26) reads `prefersDark ? "dark" : "dark"` — forcing dark mode against the user's OS setting; [layout.tsx:25](apps/web/app/layout.tsx#L25) hardcodes `themeColor: "#08090C"`.
   - [CustomCursor.tsx:7, L16-L28](apps/web/components/landing/CustomCursor.tsx#L7) and [ExplodedCredential.tsx:103, L114](apps/web/components/landing/ExplodedCredential.tsx#L103) drive continuous input/scroll state through `useState`, triggering React re-renders every frame. `ExplodedCredential.tsx` also uses Tailwind v4-only `shadow-2xs`/`shadow-xs` in a Tailwind `3.4.6` app ([package.json:24](apps/web/package.json#L24)).
   - [Footer.tsx](apps/web/components/Footer.tsx) mounts globally in [layout.tsx:93](apps/web/app/layout.tsx#L93) (broken `#anchor` links on app pages, unused `Terminal` import at `L3`, empty trailing `<div>` at `L92`).
   - Native `prompt()` is used for rejection in [queue/[id]/page.tsx:147](apps/web/app/issuer/queue/%5Bid%5D/page.tsx#L147) alongside `confirm()` (`L119`, plus [admin/institutions/page.tsx:73, L99](apps/web/app/admin/institutions/page.tsx#L73)). The custom Revoke modal in [issuer/credentials/page.tsx:136-190](apps/web/app/issuer/credentials/page.tsx#L136-L190) has no `role="dialog"`, `aria-modal`, Escape handler, or focus trap.
   - [dashboard/page.tsx:64](apps/web/app/dashboard/page.tsx#L64) loads the candidate's own dashboard from the *public* `/u/:username` endpoint — hiding rejected credentials and failing completely before a username handle is set.
   - Status-colour contradiction: `revoked` renders **amber** in [verify/[id]/page.tsx:136](apps/web/app/verify/%5Bid%5D/page.tsx#L136) and **rose** in [verify/[id]/page.tsx:225](apps/web/app/verify/%5Bid%5D/page.tsx#L225) and [issuer/credentials/page.tsx:221](apps/web/app/issuer/credentials/page.tsx#L221).
   - Security-theater admin copy: `"ACTIVE DEFENSE // NODE_SYNCED"` ([admin/page.tsx:101](apps/web/app/admin/page.tsx#L101)) and `"ENFORCING"` (`L362`); raw JSON `<pre>` blobs visible in `mobile-issuer-admin.png` `admin-audit`.
   - `/verify` index route does not exist (`apps/web/app/verify/page.tsx` is missing).

### Screenshot-specific defects (`docs/audit/`)
- **`mobile-public-candidate.png` (390px):** Hero headline eats 4 lines and hides the input/CTA below the fold; `cand-dashboard` 2×2 KPI card `"Revoked / Superseded"` wraps to 2 lines, misaligning `0` below `1 / 1 / 0`; `cand-upload` title wraps to 3 dense lines above an oversized form; auth cards (`my-12 p-8`) push submit buttons below the fold.
- **`mobile-issuer-admin.png` (390px):** Pre-patch navbar clips `Chain`, `Users`, `Audit Log`, `Logout`; `issuer-queue` filter buttons wrap into unequal 1-line and 3-line rectangles; `issuer-review` renders a blank full-viewport white iframe (`{"error":"no"}`) above the credential details; `issuer-chain` nests 3 bordered containers, leaving <300px usable width for 64-char hashes.
- **`desktop-dark.png` & `desktop-light.png`:** Light mode already reads calmer and more trustworthy than dark mode, yet mixes 4 coloured 1px KPI borders with a dark terminal hero widget and raw browser PDF/JSON viewer; `verify` shows massive nested card padding and a broken QR image slot.

---

## 1. Critique of Section 4 (`docs/ARCHITECTURE-PLAN.md`)

| Subsection | Concrete Gap or Flaw |
|---|---|
| **§4.1 Visual direction** | **"Calm, official and readable"** is a mood, not a visual language — without typography, neutrality temperature, elevation, and anti-pattern locks, it produces generic default Tailwind/shadcn SaaS. **"Inter or Geist"** punts the defining typographic choice and gives no scale, weights, line heights, or `tabular-nums` rule. **Unresolved dual-accent clash:** the repo already has both `#1E5F74` (`accent`) and `#10B981` (`phosphor`); §4.1 never picks one or forbids brand buttons from using green (which collides with Verified). **Wrong semantic taxonomy:** lumping `"Revoked or failed (red)"` merges two legally distinct states — a legitimately revoked credential (intact chain, issuer action) vs. a tampered/failed proof (integrity breach) — and omits `unconfirmed` (neutral) and `rejected`. **No default-theme decision:** live code forces dark mode even on light OS settings ([ThemeContext.tsx:26](apps/web/context/ThemeContext.tsx#L26)), contradicting the "passport / bank statement" metaphor. **No nesting/elevation rule** to kill card-inside-card-inside-card clutter. |
| **§4.2 Design system** | Lists generic shadcn primitives but omits Provenance's actual domain primitives: `HashDigest`, `ChainLinkNode`, `CheckpointSeal`, `SignalHintCard` (visually subordinate to decisions), `DocumentPageViewer` (pinch-zoom, page strip, keyboard nav), `ShareLinkCard`, `KeyFingerprint`, `CommandPalette` (replacing the dead navbar search), and `BulkSelectionBar`. Doesn't address `lucide-react` stroke standardization or replacing default shadcn slate styling. Omits fixing `Permissions-Policy: camera=()` ([next.config.mjs:19](apps/web/next.config.mjs#L19)). |
| **§4.3 Navigation** | Gives Candidate a **top bar** on desktop while Staff and Admin get a **left sidebar** — leaving nowhere clean for desktop Candidate `Share`, `Settings/Privacy`, and `Verify`. Candidate mobile bottom tabs (`Credentials · Add · Share · Profile`) strand `Privacy` and `Log out` inside `Profile`. Admin mobile tabs aren't even named (`"Bottom tabs plus More"`). Lists `"Verify"` in the visitor top bar when `/verify` (`app/verify/page.tsx`) does not exist. Omits `env(safe-area-inset-bottom)`, pending queue count badges, multi-institution switcher (needed with Better Auth organizations), and Next.js route groups to stop `<Footer />` leaking into app shells. |
| **§4.4 Key screens** | **Public verify:** ignores `hashVersion = 1` legacy unsigned entries, missing/withdrawn holder-name consent, expired share links, offline state, and `@media print` styles. Conflates Phase 2 checks (v2 hash chain) with Phase 3 checks (Ed25519 signature, Bitstring Status List, RFC 3161 TSA). **Issuer review:** sticky mobile Approve/Reject bar collides with bottom tabs unless tabs hide on detail views; single-key `A` shortcut approving an immutable ledger entry needs a focus guard + confirmation sheet/drawer; missing preset rejection reasons. **Add credential:** omits async `pg-boss` failure/retry/timeout UX, duplicate `rawFileHash` UX, and camera framing guidance. **Landing page:** `"hero + sample box + 3 steps + 3 audiences + security + FAQ"` is a template SaaS brochure that throws away the repo's only distinctive idea — the real client-side WebCrypto hash dropzone and tamper-cascade proof. **Missing screens altogether:** Auth (`login`, `register`, `register/institution` with DNS TXT challenge UI), Passkey/2FA setup, invite/claim-credential flow (H5), public `/u/[username]`, `/issuer/chain`, `/admin/users`, `/admin/audit-log`, `/settings/privacy`, `404`, and expired share link states. |
| **§4.5 Mobile plan** | Understates iOS Safari PWA friction (7-day storage eviction when not installed, manual Add-to-Home-Screen, no Background Sync, Web Push gated on installation, inconsistent `BarcodeDetector` support). Doesn't provide a role-based matrix or numeric triggers for when Expo is justified. Treats Digital Credentials API as near-term replacement before adoption warrants it. |
| **§4.6 Accessibility & speed** | Misses **non-text / focus-ring / input-border contrast (3:1, WCAG 1.4.11)**, **2.5.8 Target Size**, **2.4.11 Focus Not Obscured** (critical with sticky headers + sticky bottom tabs + sticky Approve bar), **2.5.7 Dragging Movements** (upload/zoom alternatives), **3.3.8 Accessible Authentication**, **1.4.10 Reflow at 320px/200% zoom**, `prefers-reduced-transparency`, and `forced-colors`. Misses **INP (≤ 200ms)**, **TTFB (≤ 600ms)**, **FCP (≤ 1.8s)**, font weight/byte budgets, and whether "150 KB JS" is gzipped/brotli or raw. Automated axe checks miss ~60% of real WCAG defects (keyboard traps, focus order, live-region verbosity). |

---

## 2. `DESIGN.md` — Visual Language: **Archival Precision**

> Ready to drop verbatim into `DESIGN.md` after adopting Tailwind v4 + `@theme`.

### 2.1 Visual Theme & Brand Concept

- **Name:** **Archival Precision**
- **Concept:** Physical diplomas earn authority through quiet paper, permanent ink, embossed seals, and registrar ledgers — not glowing consoles. Digital verification earns authority through alignment, hairline geometry, fast legibility, and verifiable math. **Archival Precision** fuses both: the tactile calm of a Swiss university registry with the surface discipline of Linear, Stripe, Vercel, and Apple Wallet.
- **Default Theme:** **Light mode ("Mineral Paper") by default** when no preference is stored, respecting `prefers-color-scheme: dark` automatically (`ThemeContext.tsx` bug fixed). Dark mode (**"Graphite Archive"**) is a first-class peer — never a neon hacker skin.
- **Taste Dials (contextual per surface):**
  - *App consoles (Issuer, Admin, Candidate):* Density `5/10` (balanced data), Variance `3/10` (predictable, scannable), Motion `3/10` (crisp, functional).
  - *Public Verify & Profile:* Density `4/10` (spacious, authoritative), Variance `4/10`, Motion `4/10` (one deliberate verdict reveal).
  - *Marketing Landing:* Density `3/10` (airy editorial), Variance `6/10` (asymmetric rhythm), Motion `5/10` (tactile proofs, zero scroll hijacks).
- **One Surface Rule (Anti-Clutter):** Maximum **1 card border nesting level** (Canvas → Surface Card → *hairline dividers or subtle background tint*, never Card inside Card inside Card). Use whitespace and `1px` top dividers instead of nested boxes.

---

### 2.2 Typography System

Eliminate the 3-font clash (`Space Grotesk` + OS fallback + `JetBrains Mono`). Load **2 variable fonts** via `next/font/google` (`display: "swap"`), total transfer target **≤ 90 KB** compressed:

- **UI & Display:** **`Geist`** (variable `400–700`, `--font-geist-sans`). Sharp neo-grotesque proportions, authoritative at 56px tight display and legible at 14px dense tables, clean built-in tabular figures. *Never* `Inter` (generic default), *never* `Space Grotesk` (sci-fi crypto-startup tell), *never* display serifs (`Fraunces`, `Instrument Serif`) in UI chrome.
- **Cryptographic Data Only:** **`Geist Mono`** (variable `400–500`, `--font-geist-mono`). Restricted strictly to: SHA-256 digests, `did:web` identifiers, `seq` numbers, DNS TXT tokens, certificate IDs, credential UUIDs, JSON exports, and raw event timestamps inside ledger/audit rows. **Banned** on buttons, nav links, section eyebrows, marketing prose, and status badges.
- **Document Artifact Exception (Phase 3 PDF only):** **`Source Serif 4`** is permitted *exclusively* inside generated printable/verifiable PDF diplomas — never on web UI chrome.

| Role | Font | Size (`clamp` / fixed) | Weight | Line Height | Tracking | Measure / Rules |
|---|---|---|---|---|---|---|
| Display Hero (`h1` landing) | Geist | `clamp(2.25rem, 4.8vw, 3.75rem)` (36–60px) | `600` | `1.06` | `-0.035em` | Max `18ch`, sentence case |
| Verdict Title (`h1` verify) | Geist | `clamp(1.75rem, 3vw, 2.25rem)` (28–36px) | `600` | `1.12` | `-0.025em` | Max `28ch` |
| Page Title (`h1` app) | Geist | `1.5rem` (24px) | `600` | `1.2` | `-0.02em` | Single line on desktop |
| Section Heading (`h2`) | Geist | `1.25rem` (20px) | `600` | `1.25` | `-0.015em` | — |
| Card Heading (`h3`) | Geist | `1rem` (16px) | `600` | `1.35` | `-0.01em` | — |
| Body / Form Inputs | Geist | `1rem` (16px) | `400` | `1.55` | `0` | Max `65ch`; **16px floor on all inputs** (prevents iOS Safari zoom) |
| UI Label / Table Cell / Button | Geist | `0.875rem` (14px) | `500` / `600` | `1.4` | `0` | `tabular-nums` on counts, dates, KPIs |
| Secondary Meta / Helper | Geist | `0.8125rem` (13px) | `400` | `1.45` | `0` | Hard floor for readable prose |
| Status Badge / Micro Label | Geist | `0.75rem` (12px) | `500` | `1.2` | `+0.01em` | **12px absolute floor** across the app; sentence/title case (no shouting ALL-CAPS) |
| Digest / Hash / ID | Geist Mono | `0.8125rem` (13px) | `400` | `1.5` | `0` | `tabular-nums lining-nums`, `break-all` in inspect, middle-ellipsis in tables |

---

### 2.3 Colour Tokens (Exact Hex, WCAG-Verified)

**Design rules:**
- **Neutral cool mineral palette** across both modes — zero warm/cool gray drift, zero pure `#000000`.
- **Single Brand Accent:** **Archival Petrol** (`#145369` light / `#68B8D1` dark — evolved directly from the repo's `#1E5F74`, saturation `≤ 68%`). Reserved for links, active navigation bars, focus rings, and selection highlights.
- **Primary CTAs use Ink, not green or accent:** `#0E1116` on light, `#F0F2F5` on dark. Verified green is *never* used for generic navigation or Sign In buttons.
- **Opaque tinted status surfaces in Dark Mode:** eliminates every translucent compositing failure seen in `dark-contrast-issuer-review.png`.
- **6 distinct trust states** (never colour alone — always paired with a unique Lucide glyph + explicit word label).

#### Surface, Text, Border & Brand Tokens

| Token | Light ("Mineral Paper") | Dark ("Graphite Archive") | Role / Verified Contrast |
|---|---|---|---|
| `--bg-canvas` | `#F7F8FA` | `#0B0D11` | Global page background |
| `--bg-surface` | `#FFFFFF` | `#12151B` | Primary cards, sidebars, sheets |
| `--bg-subtle` | `#EFF1F5` | `#181C24` | Table headers, secondary panels, hover row |
| `--bg-elevated` | `#FFFFFF` | `#1F242E` | Popovers, dialogs, dropdowns (with shadow) |
| `--bg-inset` | `#E6E9EF` | `#0E1116` | Hash/code/JSON blocks, segmented track |
| `--bg-inverse` | `#0E1116` | `#F0F2F5` | Primary CTA fill, tooltip fill |
| `--text-inverse` | `#FFFFFF` | `#0B0D11` | Text on `--bg-inverse` (`18.9:1` / `17.3:1`) |
| `--text-primary` | `#0E1116` | `#F0F2F5` | Headings, body, primary values (`17.8:1` / `16.3:1` on surface) |
| `--text-secondary` | `#3E4652` | `#B6BECB` | Supporting copy, table secondary (`9.5:1` / `9.8:1` on surface) |
| `--text-muted` | `#5B6472` | `#8C96A6` | Labels, metadata, timestamps (`6.0:1` / `6.1:1` on surface) |
| `--text-subtle` | `#646D7A` | `#7F8998` | Placeholders, footers (`5.2:1` / `5.2:1` on surface; beats old `#64748B` ~3.8:1 fail) |
| `--border-subtle` | `#E4E7EC` | `#1E232D` | Structural hairlines, row dividers |
| `--border-default` | `#CFD5DE` | `#2A303C` | Card outlines, button outlines |
| `--border-strong` | `#86909E` | `#5E687A` | **Form input & control borders** (`3.2:1` / `3.2:1` — passes WCAG 1.4.11) |
| `--brand` | `#145369` | `#68B8D1` | Links, focus ring, active nav (`8.5:1` / `8.2:1` on surface) |
| `--brand-hover` | `#0E3D4E` | `#84C7DC` | Hover state for brand links/accents |
| `--brand-bg` | `#EBF4F7` | `#112832` | Active nav tint, selected row (`7.6:1` / `6.8:1` fg on bg) |
| `--brand-border` | `#B2D3DE` | `#234B5B` | Selected control border |
| `--focus-ring` | `#145369` | `#68B8D1` | 2px outline, 2px offset (`8.0:1`+ against canvas) |

#### Trust & Workflow Status Tokens (6 Distinct States)

| State | Meaning | Light `fg` / `bg` / `border` / `solid` | Dark `fg` / `bg` / `border` / `solid` | fg-on-bg Contrast | Paired Glyph |
|---|---|---|---|---|---|
| **`verified`** | Issuer confirmed; proof & chain valid | `#046C4E` / `#ECFDF5` / `#A7E3CA` / `#047857` | `#5FD4A6` / `#0D251C` / `#1B4D3B` / `#047857` | `6.1:1` L / `8.8:1` D | `BadgeCheck` |
| **`pending`** | Awaiting issuer review / job running | `#264396` / `#EEF2FC` / `#C2D1F4` / `#2F54BA` | `#91B4FA` / `#121E36` / `#243B69` / `#2F54BA` | `8.1:1` L / `8.0:1` D | `Clock` |
| **`review`** | Forensic hint (**reviewer only, never public verdict**) | `#8A4B08` / `#FEF7EC` / `#F1CFA0` / `#B45309` | `#F2BE64` / `#261C0D` / `#543D16` / `#B45309` | `6.4:1` L / `9.6:1` D | `AlertTriangle` |
| **`revoked`** | Once verified, withdrawn by issuer (chain intact) | `#8F1D36` / `#FCF1F3` / `#EBC1CA` / `#9F1E3A` | `#F598AA` / `#291219` / `#5C2433` / `#9F1E3A` | `7.9:1` L / `8.3:1` D | `Ban` |
| **`danger`** | Tampered hash / invalid signature / chain break | `#A31919` / `#FEEFEF` / `#F5BDBD` / `#B91C1C` | `#FA918A` / `#2B1111` / `#612323` / `#B91C1C` | `6.9:1` L / `7.9:1` D | `ShieldAlert` |
| **`neutral`** | Unconfirmed / self-submitted / legacy info / rejected* | `#47515E` / `#F1F3F6` / `#D5DBE3` / `#3E4652` | `#B6BECB` / `#1B2028` / `#323946` / `#47515E` | `7.3:1` L / `8.8:1` D | `FileText` (`XCircle` for rejected) |

*\*`rejected` uses `neutral` fill + `XCircle` icon in `revoked` ink so declined self-claims never look like cryptographic tampering, and `legacy unsigned` (`hashVersion = 1`) uses `neutral` tint + `Info` icon. All `solid` fills pair with `#FFFFFF` text (minimum `5.0:1` for `review` `#B45309`). QR containers always lock to `#FFFFFF` canvas with `#0E1116` modules and `16px` quiet zone.*

#### Ready-to-Use CSS Custom Properties (`globals.css` / Tailwind v4)

```css
:root {
  color-scheme: light;
  --bg-canvas: #F7F8FA;      --bg-surface: #FFFFFF;     --bg-subtle: #EFF1F5;
  --bg-elevated: #FFFFFF;    --bg-inset: #E6E9EF;       --bg-inverse: #0E1116;
  --text-primary: #0E1116;   --text-secondary: #3E4652; --text-muted: #5B6472;
  --text-subtle: #646D7A;    --text-inverse: #FFFFFF;
  --border-subtle: #E4E7EC;  --border-default: #CFD5DE; --border-strong: #86909E;
  --brand: #145369;          --brand-hover: #0E3D4E;    --brand-bg: #EBF4F7;    --brand-border: #B2D3DE;
  --focus-ring: #145369;

  --verified-fg: #046C4E;    --verified-bg: #ECFDF5;    --verified-border: #A7E3CA; --verified-solid: #047857;
  --pending-fg:  #264396;    --pending-bg:  #EEF2FC;    --pending-border:  #C2D1F4; --pending-solid:  #2F54BA;
  --review-fg:   #8A4B08;    --review-bg:   #FEF7EC;    --review-border:   #F1CFA0; --review-solid:   #B45309;
  --revoked-fg:  #8F1D36;    --revoked-bg:  #FCF1F3;    --revoked-border:  #EBC1CA; --revoked-solid:  #9F1E3A;
  --danger-fg:   #A31919;    --danger-bg:   #FEEFEF;    --danger-border:   #F5BDBD; --danger-solid:   #B91C1C;
  --neutral-fg:  #47515E;    --neutral-bg:  #F1F3F6;    --neutral-border:  #D5DBE3; --neutral-solid:  #3E4652;
}

.dark {
  color-scheme: dark;
  --bg-canvas: #0B0D11;      --bg-surface: #12151B;     --bg-subtle: #181C24;
  --bg-elevated: #1F242E;    --bg-inset: #0E1116;       --bg-inverse: #F0F2F5;
  --text-primary: #F0F2F5;   --text-secondary: #B6BECB; --text-muted: #8C96A6;
  --text-subtle: #7F8998;    --text-inverse: #0B0D11;
  --border-subtle: #1E232D;  --border-default: #2A303C; --border-strong: #5E687A;
  --brand: #68B8D1;          --brand-hover: #84C7DC;    --brand-bg: #112832;    --brand-border: #234B5B;
  --focus-ring: #68B8D1;

  --verified-fg: #5FD4A6;    --verified-bg: #0D251C;    --verified-border: #1B4D3B; --verified-solid: #047857;
  --pending-fg:  #91B4FA;    --pending-bg:  #121E36;    --pending-border:  #243B69; --pending-solid:  #2F54BA;
  --review-fg:   #F2BE64;    --review-bg:   #261C0D;    --review-border:   #543D16; --review-solid:   #B45309;
  --revoked-fg:  #F598AA;    --revoked-bg:  #291219;    --revoked-border:  #5C2433; --revoked-solid:  #9F1E3A;
  --danger-fg:   #FA918A;    --danger-bg:   #2B1111;    --danger-border:   #612323; --danger-solid:   #B91C1C;
  --neutral-fg:  #B6BECB;    --neutral-bg:  #1B2028;    --neutral-border:  #323946; --neutral-solid:  #47515E;
}
```

---

### 2.4 Spacing, Radius, Shadow & Blur Scales

**Spacing (4px base grid):**
`0` · `2px` (hairline nudge) · `4px` (`1`) · `8px` (`2`) · `12px` (`3`) · `16px` (`4`, mobile page gutter) · `20px` (`5`) · `24px` (`6`, card padding desktop / section gap mobile) · `32px` (`8`, desktop gutter & app section gap) · `48px` (`12`) · `64px` (`16`) · `96px` (`24`, landing section rhythm) · `128px` (`32`, landing hero air).
- **Mobile card padding:** `16px` (fixes the 96px horizontal waste seen on `mobile-issuer-admin.png` `issuer-chain`).
- **Max widths:** Landing/marketing `1280px`; Authenticated app shell `1440px` (sidebar `240px` + fluid main); Public verify `880px` (single authoritative sheet); Auth forms `440px`; Reading measure `65ch`.
- **Breakpoints:** `390px` (design baseline) · `sm: 640px` · `md: 768px` (bottom tabs → sidebar/topbar) · `lg: 1024px` (split issuer review pane) · `xl: 1280px`.

**Radius (sharp institutional precision, not bubbly pill-cards):**
- `none` (`0px`): horizontal dividers, full-bleed bands
- `xs` (`4px`): hash/code inline chips, keyboard `kbd` hints
- `sm` (`6px`): status badges (not full pills except tiny numeric count pips), table checkboxes
- `md` (`8px`): buttons, inputs, selects, icon buttons, nav items
- `lg` (`12px`): primary cards, credential records, alert banners, verdict sheet
- `xl` (`16px`): dialogs, mobile bottom sheets, QR card container, landing hero artifact frame
- `full` (`9999px`): avatars, numeric counter pips, step nodes

**Shadow / Elevation (hairline-first; zero coloured neon glows):**

| Level | Light Mode | Dark Mode | Usage |
|---|---|---|---|
| `0` | `none` | `none` | Canvas, flat sections, inline table rows |
| `1` | `0 1px 2px rgba(14,17,22,0.04), 0 0 0 1px #CFD5DE` | `inset 0 1px 0 rgba(255,255,255,0.04), 0 0 0 1px #2A303C` | Primary cards, verdict document |
| `2` | `0 4px 12px -2px rgba(14,17,22,0.06), 0 1px 3px rgba(14,17,22,0.04)` | `0 8px 24px -4px rgba(0,0,0,0.45), 0 0 0 1px #2A303C` | Sticky action bar, hovered artifact, popovers |
| `3` | `0 20px 48px -12px rgba(14,17,22,0.16), 0 0 0 1px rgba(14,17,22,0.06)` | `0 24px 64px -12px rgba(0,0,0,0.70), 0 0 0 1px #363E4D` | Dialogs, command palette, bottom sheets |

**Blur / Translucency (strictly limited to floating chrome):**
- `none`: cards, forms, modals body, tables (solid `--bg-surface` guarantees readability)
- `blur(12px) saturate(150%)`: sticky top bar, sticky mobile bottom tab bar, sticky issuer decision bar — backed by `rgba(247,248,250,0.82)` light / `rgba(11,13,17,0.82)` dark
- `blur(6px)`: dialog/sheet backdrop scrim (`rgba(14,17,22,0.45)` light / `rgba(0,0,0,0.65)` dark)
- **Fallback:** `@media (prefers-reduced-transparency: reduce)` switches all translucent bars to opaque `--bg-canvas` / `--bg-surface`.

---

### 2.5 Motion Principles

- **Personality:** *Engraving press, not rubber ball.* Decisive deceleration, zero bounce, zero idle blinking/pulsing/floating (except real in-flight job progress). Delete `CustomCursor.tsx`, `KineticRibbon.tsx` marquee, and `animate-ping` / `animate-bounce` permanently.
- **Compositor-only:** animate `transform`, `opacity`, and `clip-path` only. Never drive continuous motion through React `useState` — use `motion/react` `useMotionValue` / CSS transitions.
- **Curves & Springs:**
  - `ease-out-archival`: `cubic-bezier(0.22, 1, 0.36, 1)` — default UI entrances, sheets, accordions
  - `ease-in-out-archival`: `cubic-bezier(0.4, 0, 0.2, 1)` — state toggles, tab underlines
  - `spring-tactile`: `{ type: "spring", stiffness: 420, damping: 36, mass: 0.8 }` — shared-element tab indicator, button press (`scale: 0.985`), dialog scale-in
- **Duration Scale:**
  - `instant` (`80ms`): hover ink shift, active button press
  - `fast` (`150ms`): tooltips, checkbox tick, copy icon swap (`Copy` → `Check`)
  - `base` (`220ms`): dropdowns, tab indicator slide, accordion expand, toast entry
  - `deliberate` (`320ms`): drawer/sheet slide, modal open, route cross-fade
  - `ceremonial` (`520ms` max total): **Verify Verdict Seal Reveal** only — never repeat on re-render or navigation back
- **Reduced Motion:** `@media (prefers-reduced-motion: reduce)` collapses all transforms/springs to `opacity` fades ≤ `120ms` (or `0ms` for continuous progress indicators), keeping every state change legible via `aria-live="polite"`.

---

### 2.6 Signature Moments (3 Purposeful Interactions)

#### 1. Verify Verdict Reveal (`/verify/[id]`)
*Never fake latency — reflect the real verification response.* Because the public verify page is **server-rendered** (Phase 2), the verdict **arrives fully rendered in HTML immediately** for instant LCP, SEO, and WhatsApp/LinkedIn crawlers; there is **no spinner hiding the verdict**.
- **On initial client hydration (optional ceremonial polish, runs once, skipped under `prefers-reduced-motion`):**
  1. Top status hairline sweeps left → right (`transform: scaleX`, `280ms`, `ease-out-archival`) in the verdict's semantic colour (`--verified-solid`, `--revoked-solid`, `--danger-solid`, `--pending-solid`).
  2. Seal glyph (`BadgeCheck` / `Ban` / `ShieldAlert`) crisp-settles (`scale 0.92 → 1`, `opacity 0 → 1`, `240ms`).
  3. The **"How we checked"** checklist reveals its rows with `40ms` stagger (max 4 rows = `160ms`).
- **On user click "Re-verify now" (Phase 3 client-side WebCrypto/signature re-check):** real async step ticks (`Checking signature` → `Checking issuer key` → `Checking revocation list` → `Checking public checkpoint`), never simulated timers.
- **Honesty rule by phase:** Phase 2 renders 2 honest rows (`Record status` · `Hash chain v2 link check`, plus `Legacy unsigned (v1)` note if `hashVersion === 1`); Phase 3 expands to 4 rows (`Ed25519 signature` · `Domain-verified issuer key` · `Bitstring revocation list` · `Timestamped checkpoint`).

#### 2. Ledger / Hash-Chain Visualisation (`/issuer/chain`, landing proof, `/verify/[id]` detail)
Replaces nested bordered cards with a **vertical architectural spine** that *shows* linkage mechanically (like a railway interlocking diagram or Git graph, never glowing blockchain cubes):
- **Intact state:** `2px` continuous vertical conduit connecting circular `seq` nodes (`#1`, `#2`, `#3` in `Geist Mono`, `tabular-nums`) along the left rail (`28px` gutter on mobile, `48px` on desktop). Between every two nodes, a miniature **hash bridge pill** displays the matching 8-char digest prefix (`prevHash 7c3b…` ──▸ `contentHash 7c3b…`) so anyone *sees* the link without reading 64 characters. Expanding a row reveals the full 64-char `contentHash`, `prevHash`, `hashVersion` badge (`v2 chained` vs `v1 legacy · unsigned`), `createdBy`, `canonicalData` diff, and copy-JSON button.
- **Checkpoint anchor (Phase 3):** horizontal rule spanning across the spine every N entries — **`Checkpoint #14 · Signed 14:00 UTC · RFC 3161 Timestamped`**.
- **Tampered / Broken state:** the conduit **physically splits** with a sharp diagonal break glyph (`Unlink`) at `firstBreak`; the modified node shifts to `--danger-bg` / `--danger-fg` showing an inline side-by-side `Expected` vs `Stored` hash diff highlighting the diverging characters; every downstream node drops to a dashed broken conduit with `Depends on broken #N` (still readable, visually quarantined).
- **On 390px mobile:** zero nested card frames — full-bleed hairline-divided rows along the `28px` left rail, middle-truncated digests (`a4f89d…7d8e9f`) with one-tap `Copy` + bottom-sheet `Inspect full block`.

#### 3. Upload Analysis Progress (`/dashboard/upload` — async `pg-boss`)
Replaces the blocking spinner inside the HTTP request with an **honest, resumable vertical stage rail** tied directly to job status (`SSE` or polling):
1. **Uploading file** — determinate progress bar (bytes sent / total).
2. **Checking file signature** — magic bytes, MIME, page count, SHA-256 fingerprint.
3. **Reading document text** — non-blocking OCR + rasterizing preview pages (shows realistic `"Usually 5–20s"` hint; never a fake percent bar).
4. **Checking structural signals** — metadata dates, editing software, visual template match (`pHash`).
5. **Checking public registries** *(conditional — shown only when a matching connector exists)* — e.g., Coursera public page check.
6. **Ready for your review** — transitions smoothly into pre-filled editable fields (`confirm details`), clearly tagged `"Auto-filled from document — please check"`.
- **Resilience states:** if a stage exceeds 30s, show `"Still processing — you can close this page; we'll email you when it's ready."` On failure, isolate the exact failed stage with `"Retry"` (non-destructive; keeps uploaded file) or `"Continue manually"`. If a duplicate `rawFileHash` is detected, surface a calm inline notice linking to the existing credential instead of re-creating it.

---

### 2.7 Iconography, Illustration & Empty States

- **Iconography:** Keep **`lucide-react`** (already in [package.json:13](apps/web/package.json#L13)) as the **single icon family** — do not mix sets.
  - **Global stroke:** `1.75px` (`1.5px` on `≥ 24px` display icons). Sizes: `14px` (inline micro meta), `16px` (buttons/badges/inputs), `20px` (nav/rail/toolbar), `24px` (banner seal).
  - **Zero emojis** anywhere in UI, status messages, seeds, or marketing copy (remove `🚨` in `TamperEngine.tsx:67`).
- **Illustration Direction:** **No unDraw, no flat pastel blobs, no AI-generated 3D characters, no stock photos of graduates.** Use restrained **technical line-art SVG plates** (`1px` strokes in `--border-default` and `--brand` at `0.55` opacity, geometric construction lines inspired by architectural drafting, passport guilloché rings, and micro-print borders) rendered inline (< 4 KB each). Use them sparingly: empty-state hero marks, the landing certificate cross-section, and the public verify seal watermark (`4%` opacity, pure decorative `aria-hidden`).
- **Empty States** (every one pairs a `48px` line-art mark, concise factual headline, 1-line explanation, and 1 clear action — never `"No data"`):

| Screen | Headline | Body | Primary Action |
|---|---|---|---|
| Candidate Credentials (0 items) | `No credentials yet` | `Add a diploma, certificate, or transcript to request confirmation from its issuer.` | `Add credential` → `/dashboard/upload` |
| Candidate Share Links | `No active share links` | `Create an expiring link to share selected credentials without exposing your account.` | `Create share link` |
| Issuer Queue (pending = 0) | `Queue is clear` | `New candidate verification requests will appear here and by email.` | `Issue directly` → `/issuer/issue` |
| Issuer Roster (0 items) | `No credentials issued` | `Issue a credential directly or approve a pending request to record your first entry.` | `Issue credential` |
| Issuer Ledger (0 blocks) | `Ledger not started` | `Your institution's hash chain starts at entry #1 with your first issued or verified credential.` | `Issue first credential` |
| Admin Institutions (pending = 0) | `No pending applications` | `All institutional applications have been reviewed.` | `View approved issuers` |
| Public Profile (0 published) | `No public credentials` | `@handle hasn't published any credentials yet.` | `Verify a credential ID` |
| Search / Not Found | `Record not found` | `No credential matches ID “{id}”. Check for typos or ask the holder for a current link.` | `Scan QR or search again` |

---

## 3. Per-Role Layouts & ASCII Wireframes

**Shared Shell Rules:**
- **Route groups:** `(marketing)` gets landing header + footer; `(public)` gets slim minimal header + single-line legal footer; `(app)` gets **NO marketing footer** (`Footer.tsx` removed from root `layout.tsx`).
- **Desktop `1440px`:** Persistent left sidebar (`240px`, `--bg-surface`, `1px` right hairline `--border-subtle`) for **Candidate**, **Institution Staff**, and **Admin** — fixes the §4.3 asymmetry. Top utility bar (`56px`) holds breadcrumb, `Cmd+K` search trigger, theme toggle, and account menu.
- **Mobile `390px`:** Top bar (`56px`: logo/page title + role switcher or back + compact icon action). Bottom tab bar (`64px` + `env(safe-area-inset-bottom)`, max 4 tabs, `44px+` hit zones, active pill underline). **Hidden on focused task flows** (`/issuer/queue/[id]`, `/dashboard/upload`, auth, `/verify/scan`) so sticky action bars never collide with navigation.

### 3.1 Visitor & Public Verify

**Desktop `1440px` (`/verify/[id]`):**
```text
┌────────────────────────────────────────────────────────────────────────────┐
│ [Shield] Provenance        Verify   For institutions   [Cmd+K]  [☾] Sign in│ 56px
├────────────────────────────────────────────────────────────────────────────┤
│                                                                            │
│                ┌──────────────────────────────────────────┐                │
│                │ [✓] VERIFIED · Issuer-confirmed   [Print]│  ← Verdict bar │
│                │ Confirmed by Westmere University · 2024  │    (solid top  │
│                ├──────────────────────────────────────────┤     hairline)  │
│                │ Degree · #WM-2024-CS-014                 │                │
│                │ Master of Science in Computer Science    │                │
│                │ Holder: Clara Mendes  (consented)        │  ← Fixes H1    │
│                │ ──────────────────────────────────────── │                │
│                │ Issuer              Conferred   Chain    │                │
│                │ Westmere University  Jun 2024   v2 #14   │                │
│                │ westmere.edu ✓ DNS                       │                │
│                ├──────────────────────────────────────────┤                │
│                │ ▾ How we checked                         │  ← Expandable  │
│                │   ✓ Chain entry #14 link intact (v2)     │    honest per  │
│                │   ✓ Issuer domain verified (westmere.edu)│    phase       │
│                │   ○ External signature (Phase 3)         │                │
│                │   [Download JSON]  [Inspect ledger #14]  │                │
│                ├──────────────────────────────────────────┤                │
│                │ [   QR   ]  Share or print this proof    │  ← Solid #FFF  │
│                │ [ 120×120]  [Copy link]  [Download PNG]  │    quiet zone  │
│                └──────────────────────────────────────────┘                │
│                Minimal legal line · Open-source · Report issue             │
└────────────────────────────────────────────────────────────────────────────┘
```

**Mobile `390px` (`/verify/[id]`):**
```text
┌─────────────────────────────┐
│ [Shield] Provenance  [☾][≡] │ 56px
├─────────────────────────────┤
│ ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓ │ 4px top accent
│ [✓] Verified                │
│ Issuer-confirmed by         │
│ Westmere University         │
│ ─────────────────────────── │
│ Degree · #WM-2024-CS-014    │
│ M.Sc. in Computer Science   │
│                             │
│ Holder        Conferred     │
│ Clara Mendes  Jun 2024      │
│                             │
│ Issuer                      │
│ Westmere University         │
│ westmere.edu ✓ DNS          │
│ ─────────────────────────── │
│ ▸ How we checked (2/2 ok)   │ tap expands
│ ─────────────────────────── │
│ [  Copy verification link ] │ 48px primary
│ [  Download ]  [ Show QR  ] │ 44px row
│                             │
│ Minimal legal · Report      │
└─────────────────────────────┘
```

### 3.2 Candidate

**Desktop `1440px` (`/dashboard`):**
```text
┌──────────────────┬─────────────────────────────────────────────────────────┐
│ [S] Provenance   │ Credentials                  [Search Cmd+K]  [☾] [CM ▾] │
├──────────────────┼─────────────────────────────────────────────────────────┤
│ • Credentials    │ Credentials                        [+ Add credential]   │
│   Add credential │ ─────────────────────────────────────────────────────── │
│   Share links    │ All 4 · Verified 2 · Pending 1 · Needs action 1         │
│   Public profile │                                                         │
│                  │ Title                     Issuer      Date    Status    │
│ ──────────────── │ ─────────────────────────────────────────────────────── │
│   Privacy        │ M.Sc. Computer Science    Westmere    Jun 24  [✓ Verif.]│
│   Account        │ Cloud Architecture Cert   Northbridge Sep 24  [◷ Pend.] │
│                  │ Kubernetes Admin (CKA)    CNCF        Nov 23  [○ Unconf]│
│ ──────────────── │ Honorary Doctorate        Acme Univ   Jan 24  [× Reject]│
│ [→] Log out      │                                                         │
└──────────────────┴─────────────────────────────────────────────────────────┘
```
*(No 4 giant KPI boxes for 4 credentials — single hairline summary strip above a scannable table; clicking any row opens `/dashboard/credentials/[id]` with timeline, rejection reason, visibility toggle, and share controls.)*

**Mobile `390px` (`/dashboard` + Bottom Tabs):**
```text
┌─────────────────────────────┐
│ Credentials         [+ Add] │ 56px
├─────────────────────────────┤
│ [All 4] [Verified] [Pending]│ horiz scroll
│ ─────────────────────────── │
│ [✓ Verified]                │
│ M.Sc. Computer Science      │
│ Westmere Univ · Jun 2024  › │
│ ─────────────────────────── │
│ [◷ Pending review]          │
│ Cloud Architecture Cert     │
│ Northbridge · Sep 2024    › │
│ ─────────────────────────── │
│ [○ Self-submitted]          │
│ Kubernetes Admin (CKA)      │
│ CNCF · Nov 2023           › │
├─────────────────────────────┤
│ [Creds] [Add] [Share] [Acct]│ 64px+safe
└─────────────────────────────┘
```
*(4th tab renamed **`Account`** so `Public profile`, `Privacy`, `Theme`, and **`Log out`** are all one tap away on phone!)*

### 3.3 Institution Staff (Registrar)

**Desktop `1440px` (`/issuer/queue/[id]` — Split Workview):**
```text
┌──────────────────┬─────────────────────────────────────────────────────────┐
│ [S] Provenance   │ ← Queue / Request #req-402   [Prev K] [Next J]  [CM ▾]  │
│ Westmere Univ ▾  ├──────────────────────────┬──────────────────────────────┤
├──────────────────┤                          │ B.Sc. Computer Science       │
│ ▸ Queue     [3]  │  [Page 1/2] [- 100% +]   │ Clara Mendes · @clara        │
│   Issue          │  [↻] [Download]          │ Conferred: 01 Jun 2024       │
│   Roster         │ ┌──────────────────────┐ │ Cert ID: #WM-2024-001        │
│   Ledger         │ │                      │ │ ──────────────────────────── │
│   Team           │ │   Rendered PNG/WebP  │ │ Signals (hints only)         │
│   Settings       │ │   page image         │ │ ▸ Metadata: Photoshop 25.1   │
│                  │ │   (worker-rendered,  │ │   Hint · not proof of fraud  │
│ ──────────────── │ │    never iframe!)    │ │ ▸ Date gap: +412 days        │
│   Log out        │ │                      │ │   Hint · not proof of fraud  │
│                  │ └──────────────────────┘ │ ▸ Coursera lookup: timed out │
│                  │  [p1 thumb] [p2 thumb]   │ ──────────────────────────── │
│                  │                          │ [Reject…] [Approve & Sign]   │
└──────────────────┴──────────────────────────┴──────────────────────────────┘
```
*(`J`/`K` navigate queue items; `A` opens the accessible Approve confirmation dialog — never silently writes an immutable event on stray keypress; ignored whenever an input/textarea/dialog has focus.)*

**Mobile `390px` (`/issuer/queue` and `/issuer/queue/[id]`):**
```text
Queue (with Bottom Tabs):             Review Detail (Bottom Tabs HIDDEN):
┌─────────────────────────────┐       ┌─────────────────────────────┐
│ Queue · Westmere       [+ ] │       │ ← Queue        [◷ Pending]  │
├─────────────────────────────┤       ├─────────────────────────────┤
│ [Pending 3][Approved][Rej.] │       │ [Document][Details][Signals]│ 44px tabs
│ ─────────────────────────── │       ├─────────────────────────────┤
│ B.Sc. Computer Science      │       │ ┌─────────────────────────┐ │
│ Clara Mendes · 2 signals  › │       │ │ Pinch-zoom page image   │ │
│ ─────────────────────────── │       │ │ Page 1 of 2      [↻][⤢] │ │
│ M.Sc. Data Engineering      │       │ │                         │ │
│ Devon Miles · Low concern › │       │ └─────────────────────────┘ │
├─────────────────────────────┤       ├─────────────────────────────┤
│ [Queue³][Issue][Roster][More]       │ [Reject…] [Approve & Sign]  │ sticky 64px
└─────────────────────────────┘       └─────────────────────────────┘
```
*(`More` sheet contains `Ledger`, `Team`, `Settings`, `Switch institution`, `Theme`, and `Log out`.)*

### 3.4 Platform Admin

**Desktop `1440px` (`/admin/institutions`):**
```text
┌──────────────────┬─────────────────────────────────────────────────────────┐
│ [S] Provenance   │ Institutions             [Search Cmd+K]  [☾] [Admin ▾]  │
│ Platform Admin   ├─────────────────────────────────────────────────────────┤
├──────────────────┤ Pending 2 · Approved 5 · Rejected 1                     │
│   Overview       │ ─────────────────────────────────────────────────────── │
│ ▸ Institutions 2 │ Apex Institute of Technology  [◷ Pending]   apex.edu    │
│   Users          │ Applied 2d ago · Contact: dean@apex.edu                 │
│   Security log   │ Evidence:  ✓ Email verified  ✓ DNS TXT ok   Domain 14y  │
│   Health         │                               [Reject…]  [Approve]      │
│ ──────────────── │ ─────────────────────────────────────────────────────── │
│   Log out        │ Northgate College             [◷ Pending] northgate.edu │
│                  │ Applied 5h ago · Contact: reg@northgate.edu             │
│                  │ Evidence:  ✓ Email verified  ✗ DNS TXT pending          │
│                  │                               [Reject…]  [Approve dis.] │
└──────────────────┴─────────────────────────────────────────────────────────┘
```
*(In `/admin/audit-log`, replace raw JSON `<pre>` blobs with scannable structured columns: Time · Severity badge · Event · Actor · Target · expandable detail drawer with formatted JSON.)*

**Mobile `390px` (`/admin` + Bottom Tabs — explicitly named, fixing §4.3):**
```text
┌─────────────────────────────┐
│ Admin · Overview        [☾] │
├─────────────────────────────┤
│ Action needed               │
│ 2 institutions pending    › │
│ 4 security alerts         › │
│ ─────────────────────────── │
│ Platform summary            │
│ Users                129    │
│ Approved issuers       5    │
│ Verified credentials  78    │
│ Revoked / rejected     2    │
├─────────────────────────────┤
│ [Home][Inst.²][Log][More]   │ 64px+safe (`More`: Users, Health, Theme, Log out)
└─────────────────────────────┘
```

---

## 4. Landing Page Structure & Copy Direction

**Design goal:** Keep the **genuine proof mechanics** (interactive client-side SHA-256 dropzone + interactive tamper-cascade diagram) while stripping every trace of hacker-terminal theater, 3D scroll hijacks, fake telemetry, and AI clichés.

| # | Band | Layout (Asymmetric, Not 3-Equal-Cards) | Copy Direction |
|---|---|---|---|
| 1 | **Hero** | 2-column split (left copy + verify input, right interactive Credential & Local SHA-256 Card — zero macOS window dots, zero `WEB_CRYPTO_INTEGRITY_LAB`). Single primary CTA (`Verify a credential`), quiet text link (`For institutions →`). Fits completely inside `1440×900` and hero headline + verify box fit above fold on `390×844`. | **Headline:** `Check whether a credential was really issued.` **Subhead:** `Institutions confirm degrees and certificates in a tamper-evident ledger. Employers verify any link or QR code in seconds, without creating an account.` |
| 2 | **Live Proof Bar** | Clean two-pane interactive sheet: drop any PDF to compute its SHA-256 **locally in the browser** (`"Computed in your browser — the file never leaves your device."` **Labelled `Local fingerprint`, NEVER `LEDGER_VERIFIED`!**), OR paste a real ID / click `Inspect a sample verified credential` (real fictional Westmere record). | Honest helper: `Try a sample record or fingerprint a PDF locally. Samples are fictional demonstration data.` |
| 3 | **How It Works (3 horizontal hairline steps, no boxed cards)** | `01 Submit or issue` · `02 Institution confirms` · `03 Anyone verifies` separated by crisp horizontal rules with small line-art diagrams. | Plain verbs; explicitly notes `"Automated file checks only assist reviewers. Only the issuing institution can mark a credential verified."` |
| 4 | **Interactive Integrity Proof** | Refined horizontal 3-node ledger strip (our **Hash-Chain Visualisation**, NOT the old 3-card neon grid or 380vh 3D stack) with one button: `Change one field` → shows the exact digest mismatch breaking downstream links → `Reset`. | **Heading:** `Tamper-evident by structure.` **Body:** `Every entry includes the hash of the entry before it. Edit an earlier record and every link after it fails verification.` |
| 5 | **Built for Three Roles (2+1 asymmetric grid)** | Left column: **Employers & background checkers** (dominant — QR/link/API, zero login). Right stacked: **Candidates** (own shareable link, expiring shares) and **Registrars** (queue + direct issue + CSV). | Zero jargon. No `"Eliminate forever"` exaggeration. |
| 6 | **Honest Security Ledger** | Two-column stark table: **`What works today`** vs **`On the roadmap (Phase 3)`** — single most persuasive trust signal in a credential product. | Explicitly admits today's ledger is database-hosted SHA-256 v2 chained (unsigned until KMS/VC 2.0/RFC 3161 checkpoints ship). |
| 7 | **FAQ** | Single-column accordion (`max-w-2xl`), 5 real buyer questions: *Is a clean file scan proof of authenticity?* · *What happens if an institution isn't on Provenance?* · *Are candidate documents public?* · *What does "Revoked" mean?* · *Why not a blockchain?* | Concise, direct, zero defensiveness. |
| 8 | **Closing CTA + Footer** | Quiet hairline-bordered closing band (`Create a free candidate account` / `Apply as an institution`) + concise 3-column footer (Product · Verification · Legal/Source). | `Provenance · Open-source (MIT) · No tracking cookies.` |

**Banned Copy & AI Clichés:**
Never use: `MATHEMATICAL TRUTH`, `ZERO INSTITUTIONAL DOUBT`, `MAINNET`, `ACTIVE DEFENSE`, `NODE_SYNCED`, `ENFORCING`, `ZERO-KNOWLEDGE`, `RFC-6962`, `ECDSA` (until Phase 3 ships), `99.99% SLA`, `Elevate`, `Seamless`, `Unleash`, `Next-Gen`, `Empower`, `Revolutionize`, `Scroll to explore`, or any real university name (`MIT`, `Stanford`, `Oxford`).

---

## 5. Verdict: PWA vs. Expo Native App

**Verdict: Ship Responsive Web + Installable PWA in Phase 2. Defer Expo until triggered by real product demand (Phase 5 or later).**

| Dimension | PWA (Phase 2) | Expo / React Native (Phase 5) |
|---|---|---|
| **Verifier / Employer experience** | Zero-install URL/QR open (critical — nobody downloads an app to check one resume link) | Friction kills conversion |
| **Registrar / Admin workflow** | Desktop-first split-pane review; rare mobile triage works well in browser | Unnecessary |
| **Candidate daily utility** | Good for offline viewing of saved credentials, share links, camera PDF capture (`<input capture>`) | Better only for native Wallet passes, biometric app lock, reliable push |
| **Camera QR scanning** | Works via `getUserMedia` + lightweight WASM/JS decoder (after changing `Permissions-Policy` to `camera=(self)`). `BarcodeDetector` still lacks full iOS Safari parity | Instant native OS camera |
| **iOS Push & Storage reality** | **Major caveat:** Web Push requires the user to manually Add to Home Screen (iOS 16.4+) — no install prompt banner. Uninstalled Safari origins risk **7-day ITP eviction** of cached data | First-class APNs / FCM push, persistent storage |
| **Maintenance cost** | Single Next.js codebase, zero app-store review delays | Second UI tree, EAS builds, Apple/Google store compliance (even sharing the generated OpenAPI client) |

- **PWA scope discipline (Phase 2):** cache the app shell, `/verify` shell, and the signed-in candidate's *read-only credential metadata* (never cache unencrypted original identity PDFs on shared devices!). Skip Web Push as a critical notification channel — **email is the reliable default** (Phase 1 Outbox).
- **Clear quantitative triggers to greenlight Expo:** build it *only* if ≥ 2 hold: (1) ≥ 25% of MAU are repeat mobile candidates opening credentials ≥ 4×/month, (2) push opt-in/delivery failure materially delays verification turnaround, (3) partners require OpenID4VCI/VP native wallet holding or biometric unlock, or (4) institutional contracts explicitly require App Store/Play Store presence.

---

## 6. Accessibility & Performance Targets (Upgrading §4.6)

### Accessibility — WCAG 2.2 AA (Hard Release Gates)

| Criterion | Concrete Provenance Target | Verification |
|---|---|---|
| **1.4.3 Contrast (Text)** | `≥ 4.5:1` for all text `< 24px` (including muted helpers & placeholders); `≥ 3:1` for `≥ 24px` / `≥ 19px` bold. Every token in §2.3 exceeds `5.0:1`. | Automated axe + token matrix test |
| **1.4.11 Non-text Contrast** | `≥ 3:1` for input borders (`--border-strong`), checkboxes, switch tracks, focus rings, chart/chain connectors. | Manual contrast check |
| **1.4.1 Use of Colour** | Every status badge & banner combines colour + distinct Lucide icon + text label (checked in grayscale / deuteranopia simulation). | Visual screenshot audit |
| **2.5.8 Target Size (AA) / HIG** | Absolute minimum `44×44px` on mobile touch controls; `36px` floor on compact desktop table actions (never `< 24px`). | Playwright bounding-box assertion |
| **2.4.11 Focus Not Obscured** | Add `scroll-padding-top: 72px` and `scroll-padding-bottom: 88px` so focused items never slide behind sticky headers, bottom tabs, or the sticky Approve bar. | Playwright keyboard tab walk |
| **2.5.7 Dragging Movements** | File dropzone has native click/camera button; `DocumentPageViewer` has `+`/`−`/`Prev`/`Next` buttons alongside pinch-zoom. | Manual keyboard-only test |
| **3.3.8 Accessible Auth** | Never block paste or password managers; set proper `autocomplete` (`email`, `current-password`, `new-password`, `one-time-code`) and `inputmode`. | Playwright attribute check |
| **1.4.10 Reflow & Zoom** | Zero horizontal scroll at `320px` CSS width and `200%` browser zoom; full-height shells use `min-h-[100dvh]` (never `h-screen`). | Playwright `320×640` sweep |
| **Motion, Transparency & Forced Colors** | Respect `prefers-reduced-motion`, `prefers-reduced-transparency`, and Windows `forced-colors` (`Highlight` outline fallback). | Media-emulated Playwright tests |
| **Dialogs & Live Regions** | Radix `AlertDialog`/`Dialog` replaces all `confirm()`/`prompt()` and the Revoke modal; `aria-live="polite"` announces upload stage changes and filter counts; `aria-live="assertive"` for errors/tamper alerts. | Automated axe + VoiceOver/NVDA smoke test before major releases |

### Performance Budgets (Measured on Mid-Tier Android / Moto G-class, 4G Slow, Brotli)

| Route Class | LCP | INP | CLS | TTFB | First-Load JS (Brotli) | Notes |
|---|---|---|---|---|---|---|
| **Public Verify (`/verify/[id]`)** | `≤ 1.8s` | `≤ 150ms` | `≤ 0.05` | `≤ 500ms` | `≤ 80 KB` | Mostly RSC HTML; employers click cold from WhatsApp/ATS |
| **Landing (`/`)** | `≤ 2.2s` | `≤ 180ms` | `≤ 0.05` | `≤ 500ms` | `≤ 130 KB` | Lazy-load tamper demo + dropzone WebCrypto helper below fold |
| **App Console (`/dashboard`, `/issuer/*`, `/admin/*`)** | `≤ 2.5s` | `≤ 200ms` | `≤ 0.1` | `≤ 600ms` | `≤ 200 KB` | Lazy-load PDF page viewer & QR scanner (`next/dynamic`) |

- **Font budget:** 2 variable WOFF2 files (`Geist` + `Geist Mono`), subsetted to Latin (until Phase 5 i18n adds Devanagari subsets), `≤ 95 KB` total.
- **Image budget:** `DocumentPageViewer` renders WebP/AVIF page images sized for `max-w-1200px` (`≤ 220 KB`/page); QR served as crisp inline SVG (`< 3 KB`, zero broken `<img>` fetch).
- **CI Gates (every PR):** Lighthouse CI mobile budgets on `/`, `/verify/[id]`, `/u/[username]`; Playwright + `@axe-core/playwright` at `320px`, `390px`, and `1440px` in **both** Light and Dark themes (plus `prefers-reduced-motion: reduce`); plus automated bounding-box check failing any interactive control `< 44px` on the `390px` viewport.

---

## 7. Quick Anti-Pattern Checklist (`DESIGN.md` Guardrails)

- Never use pure `#000000`, neon glows, purple gradients, `Space Grotesk` + OS fallback, or serif fonts in UI chrome.
- Never apply raw `bg-white`, `bg-blue-50/70`, `text-gray-700`, `text-white`, or translucent `rgba()` status tints in pages — semantic CSS variables only.
- Never render a card inside a card inside a card, or keep a marketing footer inside authenticated routes.
- Never use `useState` for continuous scroll/mouse physics, custom cursors, marquees, or unrequested `animate-ping`/`animate-pulse` dots.
- Never use monospace for prose, buttons, badges, or nav items; never render readable text below `12px` or form inputs below `16px`.
- Never use `confirm()`/`prompt()`, emojis in UI, fake latency numbers, `LEDGER_VERIFIED` for unverified local files, or real university names in demo presets/seeds.
- Never ship unstyled shadcn defaults or block `camera=(self)` in `Permissions-Policy`.
