# Looking up a certificate without opening someone else's link

Some institutions publish a page for each certificate they issue. Provenance can look a certificate up there and compare the name. Today that is one site, Coursera.

The risk is server-side request forgery (SSRF): if a document could choose the address, anyone could make our server fetch anything, including machines only it can reach. So the document never chooses the address.

The code is in [`apps/api/src/services/issuer-connectors`](../apps/api/src/services/issuer-connectors).

## Who decides what

| Part of the address | Comes from |
| :--- | :--- |
| Site | A constant in the code, `www.coursera.org` |
| Whether to look at all | The institution name the graduate typed, matched whole against a fixed list |
| Path | Templates in the code |
| Certificate code | What the graduate typed or, if they typed nothing, the text read from the document. It must be 8 to 20 capital letters and digits |

A link or QR code found inside a document is never opened.

## Limits on every lookup

- The site must match exactly and use HTTPS, checked before every request and after every redirect. At most two redirects are followed.
- Three path templates per code, and eight requests in all for one document.
- Five seconds for the site to start answering.
- Answers are kept for 24 hours, so the same code isn't asked about twice.
- `ISSUER_LOOKUP_ENABLED=false` turns lookups off.

## What is kept

- The name on the page is compared and then dropped. Only its SHA-256 fingerprint is stored. It has no salt, so someone who already has a name could test whether it matches.
- The log has the site, the path, the status and the time taken. The path includes the certificate code. The page itself is never logged.

## When it can't tell

If the page can't be read, for any reason, the answer is "unavailable", never "the name is different". A code that was guessed to correct a misread letter can't count against anyone either: if it isn't found, that is also "unavailable".

## Known gaps

- Only the first 512 KB of a page is read for a name, but the whole page is downloaded first.
- The five second limit covers the start of the answer, not the download after it.

Both matter only if the fixed site itself misbehaves.
