# Looking up a certificate without opening someone else's link

Some sites publish a page or a data file for each certificate or badge. Provenance can look one up there and compare the name. Today that is Coursera, Credly and Accredible. DigiLocker works another way and has [its own section](#digilocker).

The risk is server-side request forgery (SSRF): if a document could choose the address, anyone could make our server fetch anything, including machines only it can reach. So the document never chooses the address.

The code is in [`apps/api/src/services/issuer-connectors`](../apps/api/src/services/issuer-connectors).

## Who decides what

| Part of the address | Comes from |
| :--- | :--- |
| Site | A constant in the code: `www.coursera.org`, `www.credly.com` or `api.accredible.com` |
| Whether to look at all | Coursera: the institution name the graduate typed, matched whole against a fixed list. Credly and Accredible: a badge link the graduate typed |
| Path | Templates in the code |
| Certificate code | What the graduate typed or, if they typed nothing, the text read from the document. It must be 8 to 20 capital letters and digits. For a badge, only the ID is taken out of the typed link, and the link itself is never opened |

A link or QR code found inside a document is never opened.

## Limits on every lookup

- The site must match exactly and use HTTPS, checked before every request and after every redirect. At most two redirects are followed.
- Three path templates per code, and eight requests in all for one document.
- Five seconds for the whole answer, and at most 512 KB of it is downloaded.
- "Not found" is remembered for 24 hours. A name that matched is not, because the next person to enter the same code may be someone else.
- `ISSUER_LOOKUP_ENABLED=false` turns lookups off.

## What is kept

- The name on the page is compared and then dropped. Only its SHA-256 fingerprint is stored. It has no salt, so someone who already has a name could test whether it matches.
- The log has the site, the kind of path, the status and the time taken. It has neither the certificate code nor the page.

## When it can't tell

If the page can't be read, for any reason, the answer is "unavailable", never "the name is different". A code that was guessed to correct a misread letter can't count against anyone either: if it isn't found, that is also "unavailable".

## What a badge proves

Little. Anyone can open an Accredible account and issue a badge in any name. So a match says "nothing odd", names what the badge is for and who issued it, and asks the reviewer to compare. It never confirms a degree.

Credly's address is the one its own badge pages use. It isn't documented, so it can change without notice. The lookup would then say "unavailable".

## DigiLocker

DigiLocker holds documents that Indian institutions issued to a person. The graduate signs in on DigiLocker's own page, chooses what to share, and picks one document for the upload form. The code is in [`digilocker.ts`](../apps/api/src/services/digilocker.ts).

- It needs a partner account. Without `DIGILOCKER_CLIENT_ID` and `DIGILOCKER_CLIENT_SECRET` the button isn't shown.
- Only documents that institutions issued are offered. Files people uploaded to DigiLocker themselves are refused, because they prove nothing. Aadhaar, PAN, driving licence and vehicle papers are left out.
- The file is checked against the code DigiLocker sends with it, so it can't change on the way.
- Nothing about the DigiLocker account is stored. The access token goes to the browser encrypted, works only for the same person for 30 minutes, and is cancelled after one document.
- The upload carries an encrypted receipt for that exact file. The reviewer then sees that it came from DigiLocker, what it was listed as, and whether the account's name matches. The degree still waits for the institution.

It was built from version 1.12 of the Requester API and tested only against a stand-in, never the real service.
