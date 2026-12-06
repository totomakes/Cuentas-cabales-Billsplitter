# Security

## Reporting a problem

Please don't open a public issue. Use **Security → Report a vulnerability** on this
repository, which reaches the maintainers privately. Say what you found and how to
reproduce it. Test against your own copy, not someone else's server.

## What this app protects, and what it doesn't

There are no passwords. **The code in the link is the key.** Anyone who has it can see
the bill, the names on it and what each person owes, and can change all of it. That is
what makes joining a table take two seconds, and it is the trade you accept by running
this.

| | |
|---|---|
| **Codes are short** | A bill's code is 4 characters from a set of 31, about 924,000 combinations. A trip's is 6, about 887 million. A bill's code is easy to type and possible to guess. |
| **Only photos are limited** | One connection gets 20 photos an hour and 60 a day ([`limits.js`](lib/limits.js)). Nothing slows down someone trying codes, and many connections together can still use up your OCR quota. Add limits at your host or proxy before opening it to the public. The photo limit trusts the last address in `X-Forwarded-For`, so run it behind a proxy that sets that header. |
| **Names aren't verified** | You are whoever you say you are. Two people who type "Ana" are the same Ana on that bill. |
| **Bills don't expire** | Trips are deleted 30 days after the last change. Single bills stay until you delete them from storage. |
| **Account details are stored as plain JSON** | Accounts are off by default. If you turn them on, saved bank details are only as protected as your database. |

It suits friends splitting dinner. It does not suit anything that has to stay
confidential.

## What the code does do

- The session is a random 128-bit id in an `HttpOnly` cookie. The name attached to a
  self-claim comes from that session, never from the request.
- Session ids never appear on a shared bill or trip. Push targeting stores a one-way
  hash, and even that is removed from responses.
- Everything people type, and everything read from a photo, is treated as untrusted and
  escaped before it reaches the page.
- Codes are checked for shape before they are used as storage keys.
- `/admin` doesn't exist unless `ADMIN_KEY` is set. The key travels in a header and is
  compared in constant time. The dashboard remembers it in that browser's local
  storage until you log out, so don't open it on a shared computer.
- Apple and Google identity tokens are verified against the provider's published keys,
  with the algorithm, issuer, audience and expiry all checked. Google sign-in refuses
  everyone until you set `GOOGLE_CLIENT_ID`.

## Before you go public

- [ ] Put rate limits on `/api/*`
- [ ] Set a spending cap with your OCR provider
- [ ] Make `ADMIN_KEY` long and random, or leave it unset
- [ ] Serve over HTTPS
- [ ] Rewrite `public/privacidad.html` so it is true of your server
- [ ] Keep every secret in environment variables. `.env` is git-ignored, so keep it that way
