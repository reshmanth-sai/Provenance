# Design

Provenance should feel like an official record: calm, exact, and easy to trust at a glance. A stranger opens a check page, reads one sentence, and knows where they stand.

## The one idea: the seal

Every confirmed degree has a seal drawn from its fingerprint in the record, like the engraved patterns on banknotes and certificates. Change one letter of the record and the seal changes shape. It is evidence, not decoration.

- Draw it with [`Seal`](apps/web/components/Seal.tsx), only from a real fingerprint. The page for an unconfirmed degree shows an empty ring or nothing.
- It turns red when a degree is withdrawn or its record no longer matches.
- It is always next to words that say the same thing. It is hidden from screen readers.

## Colour

The values live in [`globals.css`](apps/web/app/globals.css) and nowhere else. Use the names.

| Name | Use | Light | Dark |
| --- | --- | --- | --- |
| `--paper` | Page background | `#FCFDFC` | `#0C2732` |
| `--tint` | Notices, quiet panels | `#EDF3F2` | `#11313E` |
| `--ink` | Text, main buttons | `#10181C` | `#F3F6F2` |
| `--soft` | Secondary text, field borders | `#46535A` | `#B0C5C9` |
| `--rule` | Dividing lines | `#CBD5D6` | `#2A4B57` |
| `--petrol` | Confirmed, focus rings, where you are | `#0F4456` | `#A5DDD9` |
| `--foil` | Certificate and dialog edges | `#0F4456` | `#C9A85F` |
| `--bad` | Withdrawn, refused, errors | `#B3301D` | `#FF9580` |

Light is a certificate on white paper. Dark is a passport cover, petrol cloth with gold foil, so it is designed separately and not inverted. Colour never carries meaning alone: a status always has its word.

## Type

- **Libre Caslon Display** for headings, always at normal weight.
- **Instrument Sans** for everything else. Nothing is smaller than 12px, and only tab bar labels and the maker's name in the certificate border go below 14px.
- **JetBrains Mono** for hashes, codes and DNS records.

## Layout

- Lines and type, not cards and shadows. Lists are rows between rules, with a darker line on top.
- Corners are 3px, or 5 to 6px in the homepage demo. Only a dialog casts a shadow.
- Content is at most 1280px wide, with `max(5vw, 20px)` at the sides.
- Signed-in pages have a side menu from 1024px, and a tab bar below that: four tabs and More.
- Main buttons are 46 to 48px tall. Give anything else you tap 44px. One solid button per group; the rest are outlined.

## Motion

- Motion explains something: a seal draws itself, a sheet comes from the edge it belongs to.
- Interface motion takes 160 to 260ms with `--ease-out`. Only the homepage story and the seal take longer.
- Animate `transform` and `opacity` only.
- With reduced motion turned on, everything appears in its final state.

## Words

- Say what happened, then what it means: "Westmere University withdrew this."
- Use the reader's words: degree, confirm, withdraw. Avoid credential, revoke and hash outside the record page.
- Every claim must be true today, with its limit stated. "Nobody has confirmed this. That doesn't make it fake."
- Buttons say what they do: "Ask them to confirm", not "Submit".
- Never show a name, answer or date the record does not support.

### Hindi

- The English sentence stays in the page: `t("Check it")`. Its Hindi goes in `apps/web/lib/hi/`: `shell.ts` (menu and footer, sent to everyone), `parts.ts` (interactive parts) or `pages.ts` (the rest). A missing sentence is a type error, and an unused one fails a test.
- Keep names, degree titles and other recorded data as they were recorded.
- Devanagari headings need more line height and no tightening. `home.module.css` sets both.

## Building with it

- Signed-in screens use the kit in [`components/register`](apps/web/components/register/index.tsx): `Page`, `Field`, `Ask`, `Notice`, `Status`, `Empty`, `Waiting`. Add to it before styling something once.
- Styles are CSS modules. Tailwind 4 covers the header, footer and page frame, using the same colour names.
- `npm run test:a11y -w apps/web` opens every page in both themes at two widths and must find nothing.
- Supported browsers: Safari 16.4, Chrome 111, Firefox 128 and newer.
