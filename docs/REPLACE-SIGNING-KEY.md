# Replacing the signing key

`SIGNING_KEY` signs every downloaded degree, every withdrawal list and every checkpoint. You can replace it without breaking copies that graduates already have.

## Every time

1. Back up the current `SIGNING_KEY`.
2. Make a new one: `openssl rand -base64 48`.
3. In the API's settings, put the new value in `SIGNING_KEY` and add the old one to `OLD_SIGNING_KEYS`. Separate several with commas.
4. Restart every copy of the API at the same time. A copy still on the old settings shows newly signed records as rewritten until it restarts.
5. Wait for this line in the log. It comes soon after the start, and again every hour:
   `[KEYS] The current key has signed all … records.`
   If it says `Keep OLD_SIGNING_KEYS` instead, it lists the records that are not done. The lines above it say why.

Old copies keep checking out because the old public key stays published. Stop here if the old key is safe. Leave it in `OLD_SIGNING_KEYS` for good.

## If the old key leaked

Whoever has it can sign false degrees as any institution, so it must stop counting.

6. Only after the line in step 5, remove the leaked key from `OLD_SIGNING_KEYS` and restart again.
7. Tell graduates to download their signed copies and PDFs again. **Copies signed with the leaked key no longer check out**, because nobody can tell them from forged ones. Check pages and QR codes keep working.

Checking tools may keep the old public key for up to five minutes, or longer if they save files themselves.

Removing a key too early makes records show "Don't rely on this". Put it back in `OLD_SIGNING_KEYS`, restart, and wait for step 5.

## What this does not cover

- Changing the site address (`FRONTEND_URL`) still breaks downloaded copies, because the address is part of every signature.
- One institution's key cannot be replaced alone.
