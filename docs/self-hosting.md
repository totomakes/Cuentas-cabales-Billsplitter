# Self-hosting

It's one Node process. Pick where it runs, give it somewhere to keep data, and optionally a
key so it can read photos.

## Point it at your domain

The repository ships with `split.example.com` and `support@example.com`. Replace them once,
on a fresh clone:

```bash
npm run configure -- --domain split.yoursite.com --email help@yoursite.com
```

This edits files: the social card, the support pages and the iOS project. Commit the
result. Secrets never go through it.

## On Vercel

[`vercel.json`](../vercel.json) is already set up.

1. Push your copy to GitHub and import it in Vercel, or run `npx vercel` in the folder.
2. Add an **Upstash Redis** database from the Vercel Marketplace and connect it to the
   project. It sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`, and the app picks them up.
3. Add `GEMINI_API_KEY`.
4. Redeploy and point your domain at it.

> [!WARNING]
> Without Redis, Vercel falls back to memory. It looks like it works, then loses bills
> whenever the function restarts. Connect the database before sharing a link.

## On your own server

```bash
npm ci --omit=dev && npm start
```

It listens on port 4177, or `PORT`. Put a reverse proxy with HTTPS in front and have it send
`X-Forwarded-Proto: https`, which is how the app knows to mark the cookie `Secure`. With
[Caddy](https://caddyserver.com), which does that by default:

```
split.yoursite.com {
  reverse_proxy localhost:4177
}
```

With no Redis configured, data goes to JSON files in `data/`. That's fine for **one
process**. Back the folder up. If you run more than one process, use Redis.

## Settings

All optional. Locally they go in `.env` (start from [`.env.example`](../.env.example)). On
a host, use its environment settings.

| Variable | What it does |
|---|---|
| `GEMINI_API_KEY` | Reads receipts with Gemini. [Free key](https://aistudio.google.com/apikey). `GOOGLE_API_KEY` works too |
| `GEMINI_MODEL` | Default `gemini-flash-lite-latest`, with `gemini-flash-latest` as backup. Set it and only that model is used |
| `ANTHROPIC_API_KEY` | Reads receipts with Claude, when there's no Gemini key |
| `ANTHROPIC_MODEL` | Default `claude-opus-5` |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Storage. `KV_REST_API_URL` and `KV_REST_API_TOKEN` work too |
| `STORE_PREFIX` | Prepended to every key, so two environments can share one database |
| `ADMIN_KEY` | Turns on `/admin` |
| `APP_ENV` | Shows a badge with this text on every page. For test environments |
| `PORT` | Default `4177` |

The iOS app has [a few more](ios.md#server-settings).

## What it costs

Nothing for a group of friends, on free tiers. Prices and limits change, so check the
current ones. Two things grow with use:

- **Photos.** One model request each, and the bigger cost by far. Set a cap with the
  provider.
- **Polling.** Each open phone makes about 24 requests a minute, and each request reads the
  session and the bill. An hour-long dinner with five phones is roughly 15,000 Redis
  commands. If that's a problem, raise the 2500 ms interval in `startPolling`
  ([`core.js`](../public/core.js)).

## The admin page

Set `ADMIN_KEY` to a long random value and open `/admin`:

```bash
openssl rand -hex 32
```

It shows bills, trips, people and totals per currency. That means **other people's names
and spending**, so leave it off unless you need it.

## A test environment

Deploy a second copy with `STORE_PREFIX=beta:` and `APP_ENV=beta`. It can use the same
database without seeing the real data, and the badge tells testers where they are.

## Looking after it

**Deleting a bill.** There's no button. Delete the key `tab:CODE` in Redis (with your
prefix, if any), or `data/CODE.json`. Trips are `trip:CODE` and `data/trip-CODE.json`.

**Updating.** Pull, run `npm ci`, restart. There are no migrations.

**Before sharing it widely.** Go through the checklist in
[SECURITY.md](../SECURITY.md#before-you-go-public). Rate limiting is the important one.

## When something's off

| You see | Why |
|---|---|
| The scan button offers a sample | No OCR key reached the server. The first line it logs says which provider is active |
| Bills disappear | Vercel without Redis |
| "The receipt reader is busy" | The model is overloaded, and the app already retried. Try again shortly |
| "We've hit the reading limit" | Your provider's quota |
| You're asked your name on every visit | The cookie isn't sticking. Check HTTPS and `X-Forwarded-Proto` |
| A receipt is missing from a trip's total | It has no exchange rate. Open it and type one |
