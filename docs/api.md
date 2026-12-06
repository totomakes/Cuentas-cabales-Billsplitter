# API

JSON over HTTP, the same API the website and the app use. It has no version number and no
stability promise: if you build on it, pin a commit.

- [Basics](#basics)
- [You](#you)
- [Bills](#bills)
- [Trips](#trips)
- [Receipts in a trip](#receipts-in-a-trip)
- [Payments and closing](#payments-and-closing)
- [Everything else](#everything-else)

## Basics

**Identity is a cookie.** The first response sets `cc_sid`. Send it back on every request,
and set a name before claiming anything.

**Errors** are `{ "error": "a sentence" }`.

| Status | Meaning |
|---|---|
| 400 | Something in the request is wrong or missing |
| 401 | Needs the admin key, or a signed-in account |
| 404 | No such bill, trip or item. Trips also end up here when they expire |
| 409 | Too many simultaneous edits, or the trip is closed |
| 422 | The photo couldn't be read, or had no items on it |
| 429, 503 | The reading service hit its limit, or is busy. Try again |

**Writes return the whole updated document**, so you never need to fetch after one. Bill
routes return `{ tab }`. Trip routes return `{ trip, summary }`, where `summary` has the
calculated money in minor units ([details](split-math.md#trips)).

**To follow changes**, poll and compare `version`.

### An evening in curl

```bash
B=http://localhost:4177
J='Content-Type: application/json'

# Ana arrives and starts a bill by hand
curl -s -c ana.txt $B/api/me
curl -s -b ana.txt -H "$J" $B/api/me -d '{"name":"Ana"}'
CODE=$(curl -s -b ana.txt -H "$J" $B/api/tabs -d '{"manual":true,"restaurant":"La Esquina"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).tab.id')

# She adds the nachos and claims them
curl -s -b ana.txt -H "$J" $B/api/tabs/$CODE/items -d '{"name":"Nachos","price":9.5}'
curl -s -b ana.txt -H "$J" $B/api/tabs/$CODE/claim -d '{"itemId":"i1","claimed":true}'
```

## You

| | | |
|---|---|---|
| `GET` | `/api/me` | Your name, recent trips, and what this server can do (`ocr`, `push`) |
| `POST` | `/api/me` | `{ name }`. Up to 24 characters |

## Bills

| | | |
|---|---|---|
| `POST` | `/api/tabs` | Create one. See below |
| `GET` | `/api/tabs/:code` | Read it |
| `PATCH` | `/api/tabs/:code` | `{ tipPercent?, evenSplit? }`. `evenSplit` is a number of people, and 0 returns to splitting by item |
| `POST` | `/api/tabs/:code/items` | `{ name, price }` |
| `DELETE` | `/api/tabs/:code/items/:itemId` | |
| `POST` | `/api/tabs/:code/claim` | `{ itemId, claimed }`. Always for yourself |
| `POST` | `/api/tabs/:code/assign` | `{ itemId, name, claimed }`. For somebody else. Adds them to the roster if needed |
| `POST` | `/api/tabs/:code/roster` | `{ name }` |
| `DELETE` | `/api/tabs/:code/roster/:name` | Removes the person and their claims |

`POST /api/tabs` takes one of:

| Body | Result |
|---|---|
| `{ "image": "data:image/jpeg;base64,…" }` | Reads the photo. JPEG, PNG, WebP or GIF |
| `{ "manual": true, "restaurant": "…" }` | An empty bill |
| `{ "demo": true }` | The sample. You also get this when the server has no OCR key, with `demoUsed: true` |

The server stores who claimed what. It doesn't return what each person owes on a single
bill. Use [`receiptShares`](split-math.md#using-it-elsewhere) for that.

## Trips

| | | |
|---|---|---|
| `POST` | `/api/trips` | `{ name?, baseCurrency?, demo? }`. Currency is a three-letter code, `USD` by default |
| `GET` | `/api/trips/:code` | Read it. **If you have a name set, this also adds you to the trip** |
| `PATCH` | `/api/trips/:code` | `{ name?, baseCurrency? }`. A new currency reprices every receipt, including rates typed by hand |
| `POST` | `/api/trips/:code/members` | `{ name }` |
| `PATCH` | `/api/trips/:code/members/:name` | `{ name }`. Renames them everywhere: claims, receipts and payments |
| `DELETE` | `/api/trips/:code/members/:name` | Refused while they're on a receipt |

## Receipts in a trip

Paths start with `/api/trips/:code`.

| | | |
|---|---|---|
| `POST` | `/receipts` | `{ image }`, `{ demo: true }` or `{ manual: true, merchant, currency }`. Returns `receiptId` too |
| `PATCH` | `/receipts/:id` | Any of the fields below |
| `DELETE` | `/receipts/:id` | |
| `POST` | `/receipts/:id/items` | `{ name, price }` |
| `DELETE` | `/receipts/:id/items/:itemId` | |
| `POST` | `/receipts/:id/claim` | `{ itemId, claimed }` |

| Field | |
|---|---|
| `merchant` | Up to 60 characters |
| `paidBy` | Who paid. Empty string for nobody yet |
| `splitMode` | `"items"` or `"even"` |
| `evenAmong` | Names, for `"even"`. Everyone by default |
| `tipPercent` | 0 to 100 |
| `tax` | In the receipt's currency |
| `currency` | Changing it fetches a new rate |
| `fxRate` | What one unit of the receipt's currency is worth in the trip's. Yours beats the fetched one |

## Payments and closing

Paths start with `/api/trips/:code`.

| | | |
|---|---|---|
| `POST` | `/settlements` | `{ from, to, amount }`, in the trip's currency. A record that someone paid. It moves no money |
| `DELETE` | `/settlements/:id` | |
| `POST` | `/close` | Freezes the trip. Other changes return 409 |
| `POST` | `/reopen` | |

`summary.transfers` is the list of payments still needed. Empty means everyone is square.

## Everything else

| | | |
|---|---|---|
| `GET` | `/api/admin/overview` | Needs the `x-admin-key` header. 404 when `ADMIN_KEY` isn't set. `?real=1` leaves out obvious test data |
| `POST` | `/api/devices` | `{ token, platform }`. Registers a phone for notifications |
| `DELETE` | `/api/devices/:token` | |
| `POST` | `/api/auth/apple` | `{ identityToken }` |
| `POST` | `/api/auth/google` | `{ idToken }`. Refused unless `GOOGLE_CLIENT_ID` is set |
| `GET` | `/api/auth/history` | Trips from every device on the account |
| `PATCH` | `/api/auth/bank` | `{ bank, accountNumber, holderName, type }`, or `{ clear: true }` |
| `POST` | `/api/auth/signout` | |
| `DELETE` | `/api/auth/account` | Deletes the account. Shared bills stay, because other people are using them |

A browser page on another domain can't call this API: only the iOS app's own origin gets
CORS headers. Call it from a server, or add your origin to `APP_ORIGINS` in
[`lib/app.js`](../lib/app.js).
