<picture>
  <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/readme/banner-still-dark.svg">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/banner-still-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/banner-dark.svg">
  <img src="docs/readme/banner-light.svg" width="100%" alt="A degree for Jordan Lee, Bachelor of Science, 2024, printed over an engraved seal. The year changes to 2023. The seal twists into another shape and turns red, and the line below says: This no longer matches.">
</picture>

# Provenance

**A university confirms a degree once. After that, anyone can check it, and nobody can quietly change it.**

Maya has a job offer, and the employer wants proof of the degree. A PDF doesn't settle it, because anyone can change the name on a PDF. So let the university answer instead.

1. **Maya asks.** Maya uploads the degree and asks Westmere University to confirm it.
2. **The university confirms it, once.** Its staff check their own records and say yes. The degree gets a seal, drawn from its own words like the engraving on a banknote.
3. **Anyone can check it.** Maya sends a link. The employer opens it, with no account, and sees this:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/answer-dark.webp">
  <img src="docs/readme/answer-light.webp" width="100%" alt="A check page. It says: Westmere University confirmed this. Below are Maya Lindqvist's name, Bachelor of Science, the year 2024, and the degree's seal.">
</picture>

Someone changes the name on Maya's PDF certificate? The code printed on it still opens this page, and this page still says Maya.

Westmere University and Maya are made up. The page and its checks are real.

<br>

## Who it is for

**Graduates** ask their university to confirm a degree, then share a link, a QR code, a PDF certificate or a signed [Open Badges 3.0](https://www.imsglobal.org/spec/ob/v3p0/) file. They choose whether their name shows, can share only some facts (the year but not the name, say), and can delete their account.

**Institutions** confirm requests, or issue up to 500 degrees from a spreadsheet saved as CSV. Withdrawing a degree shows on its check page straight away.

**Employers** open the link, or drop the PDF on the check page, where it is read in the browser and never uploaded. Their own software can check up to 25 degrees in one request, and be told if one is withdrawn later.

<br>

## This page has a seal too

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/seal-dark.svg">
  <img src="docs/readme/seal-light.svg" width="100%" alt="The seal of this README, beside the fingerprint it is drawn from.">
</picture>

Change one letter of a degree and its seal comes out different. The same goes for this page. Its seal is drawn from every word you are reading, by the same code that seals a degree. Clone the repository, run `npm install`, then:

```console
$ npm run seal:check
This matches its seal.
```

Now change one letter of this file and run it again.

```console
$ npm run seal:check
This no longer matches.
```

**What that doesn't prove:** anyone who can edit this repository can also seal it again. What gives them away is the copies other people already have. Hold on to that thought.

<br>

## One of these is forged

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/pair-dark.svg">
  <img src="docs/readme/pair-light.svg" width="100%" alt="Two degrees for Jordan Lee, Bachelor of Science, 2024. Every word looks the same, but the seals behind the words have different shapes.">
</picture>

Read every word. Then look at the seals, and at the real one at the top of this page.

<details>
<summary><b>Which one?</b></summary>
<br>

**The left one.** The "a" in its "Jordan" is a Cyrillic letter. It has the same shape as ours, so you can't see it and neither can anyone reading a CV. To a computer it is a different letter, so it gives a different fingerprint and a different seal.

</details>

<br>

## Now suppose we're the ones lying

We run the database, so don't take our word for it. Say we want Maya's 2024 degree to read 2023, and we cover our tracks one step at a time. Each step includes the ones before it.

Four things get checked: does the **page** match our record, is that **record** in the public summary, does the **signature** fit the summary, and is it the same summary other people **saved**?

| We change | Page | Record | Signature | Saved copy |
| :--- | :---: | :---: | :---: | :---: |
| The page | **caught** | ok | ok | ok |
| + our record | ok | **caught** | ok | ok |
| + the public summary | ok | ok | **caught** | **caught** |
| + the signature | ok | ok | ok | **caught** |

Your own browser runs the first three checks on every check page, and the page says who did what:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/checks-dark.webp">
  <img src="docs/readme/checks-light.webp" width="100%" alt="The list of checks under the answer. Three were made by your browser, two by Provenance, and one was signed by a timestamp service.">
</picture>

Now look at the last row of the table: we hold the signing keys, so we can get past all three. Only a summary that someone else saved catches us. That is why the summaries are public, and why an outside service can sign the time on each one, so a false one can't be given an old date.

You can play the cheat yourself on the homepage, once it is running on your machine.

<br>

## What a seal can't tell you

- **That the university is any good.** We check that it controls its web address, and an administrator approves it. We don't rank it.
- **That a scan is genuine.** Software can point out things that look odd. Only a member of the institution's staff can confirm a degree.
- **That an unconfirmed degree is fake.** It means nobody has confirmed it yet. Plenty of real ones start that way.
- **That it was true to begin with.** If staff confirm a false degree, every check will agree with it. The maths shows what changed since, not whether it was right on the day.

<br>

## Decisions worth arguing about

- **No blockchain.** One signed, public summary an hour, with an outside timestamp, gives strangers something to hold us to without one.
- **The queue is a table.** Workers claim document checks straight from Postgres with `SKIP LOCKED`. A separate queue would have kept a sleeping database awake all day.
- **A stolen password can't approve a degree.** Staff also need a passkey, which only works on the real site.
- **A university has to prove its address.** It publishes a code in its own DNS. Claiming a famous name first doesn't reserve it.
- **The server never opens a link it finds in a document.** [Here is what it does instead](docs/ISSUER-CONNECTORS.md).

More: the [design](DESIGN.md), the [audit and plan](docs/ARCHITECTURE-PLAN.md) behind the rebuild, and [how to replace a signing key](docs/REPLACE-SIGNING-KEY.md).

<br>

## Run it

You need Node 22.12 or newer and Docker. To check uploaded documents, also install `tesseract` and `poppler`.

```bash
cp .env.example .env
ln -s ../../.env apps/api/.env
ln -s ../../.env packages/db/.env

docker compose up -d
npm install
npm run db:generate
npm run build -w packages/db
npm run db:deploy
npm run db:seed        # sample people and institutions, and it prints their passwords

npm run dev:api        # http://localhost:4000
npm run dev:web        # http://localhost:3000, in a second terminal
```

The public pages also come in Hindi, at `/hi`. Filling in the upload form from a file (Gemini), DigiLocker and Google Wallet stay hidden until you add their keys, named in `.env.example`.

`npm test` runs the unit tests. `npm run gate` checks the types and builds everything.

| Folder | What is in it |
| :--- | :--- |
| [`apps/web`](apps/web) | The site: Next.js, React, TypeScript |
| [`apps/api`](apps/api) | The API, the record and the document checks: Express, TypeScript |
| [`packages/db`](packages/db) | The database: PostgreSQL with Prisma |

<br>

Designed and built by [Reshmanth Sai](https://github.com/reshmanth-sai). [MIT licence](LICENSE).
