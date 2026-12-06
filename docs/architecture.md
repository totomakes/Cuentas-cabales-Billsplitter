# Architecture

About 3,000 lines of server and 4,800 of browser JavaScript, with no build step and no
framework on the client. This page is the shortest route to being able to change it.

- [The shape of it](#the-shape-of-it)
- [What gets stored](#what-gets-stored)
- [Two people tapping at once](#two-people-tapping-at-once)
- [Staying in sync](#staying-in-sync)
- [Who you are](#who-you-are)
- [Reading a receipt](#reading-a-receipt)
- [Exchange rates](#exchange-rates)
- [The browser side](#the-browser-side)
- [Tests](#tests)
- [Where it would strain](#where-it-would-strain)

## The shape of it

```mermaid
flowchart TB
  subgraph browser [public/ · runs in the browser and in the iOS app]
    app[app.js<br/>routing, home, name] --> tab[tab.js<br/>one bill]
    app --> trip[trip.js<br/>many bills]
    tab --> core[core.js<br/>state, fetch, render]
    trip --> core
    core --> bridge[bridge.js<br/>native or web?]
  end
  subgraph shared [public/ · used by both sides]
    split[split.js] --- currency[currency.js]
  end
  subgraph server [lib/]
    sapp[app.js<br/>sessions, bills, admin] --> trips[trips.js]
    sapp --> auth[auth.js]
    sapp --> push[push.js]
    sapp --> store[store.js]
    sapp --> receipts[receipts.js]
    trips --> store
    trips --> receipts
    trips --> fx[fx.js]
  end
  tab -.-> split
  trip -.-> split
  trips -.-> split
  core == HTTP ==> sapp
```

[`server.js`](../server.js) starts Express locally. On Vercel,
[`api/index.js`](../api/index.js) exports the same app as a function. Everything else is
identical.

## What gets stored

Three kinds of document, each a single JSON value under one key. In the code a single bill
is a **tab**.

| Key | Document | Lives for |
|---|---|---|
| `tab:K5T3` | One bill | Forever |
| `trip:WR7254` | A trip and all its receipts | 30 days from the last change |
| `sess:<cookie>` | A device: its name and recent trips | 1 year from the last save |

```js
// tab
{ id: "K5T3", restaurant: "La Esquina", currency: "$", tax: 0, tipPercent: 10,
  items: [{ id: "i1", name: "Pupusas revueltas", price: 6.75, claimedBy: ["Ana"] }, …],
  roster: ["Beto", "Caro"],   // people the host added
  evenSplit: 0,               // above 0: ignore items, divide by this many
  version: 14 }

// trip
{ id: "WR7254", name: "Lago de Atitlán", baseCurrency: "USD",
  members: [{ name: "Sofi", joinedAt }],
  receipts: [{ id: "r1", merchant: "COMEDOR LA ANTIGUA", currency: "GTQ", fxRate: 0.1307,
               fxSource: "auto", paidBy: "Sofi", splitMode: "items", evenAmong: [],
               items: […], tax: 27.5, tipPercent: 0 }],
  settlements: [{ id: "s1", from: "Beto", to: "Sofi", units: 5314, at, by }],
  closedAt: null, expiresAt, version: 31 }
```

A few things follow from this:

- **Names are the identity.** A claim is a string in `claimedBy`, compared without regard
  to case. Someone the host typed in and someone who opened the link are the same thing,
  so the maths has no special cases.
- **Totals are never stored.** They're recalculated from the items each time, so they can't
  disagree with them.
- **Prices are stored as decimals and calculated as integers.** See
  [split math](split-math.md).

[`store.js`](../lib/store.js) picks a backend when it loads:

| Condition | Backend | Good for |
|---|---|---|
| A Redis URL is set | Upstash Redis over HTTP | Production |
| On Vercel without one | Memory | A demo. Data vanishes on a cold start |
| Otherwise | JSON files in `data/` | Development, or a single small server |

To add another, implement the same methods. The only one that takes thought is `cas`.

## Two people tapping at once

This is the ordinary case, not an edge case. Four friends look at the same list and tap at
the same moment. With a plain read-edit-save, both requests read version 5, both write
version 6, and the second erases the first. Both phones get a success response.

So every write goes through one loop (`updateTab` in [`app.js`](../lib/app.js),
`updateTrip` in [`trips.js`](../lib/trips.js)):

```mermaid
sequenceDiagram
  participant A as Ana
  participant S as Server
  participant R as Redis
  participant B as Beto
  A->>S: claim the soup
  B->>S: claim the beer
  S->>R: read (Ana's request)
  S->>R: read (Beto's request)
  S->>R: write if unchanged ✓
  S-->>A: done
  S->>R: write if unchanged ✗
  Note over S,R: someone got there first:<br/>wait a random moment, read again, reapply
  S->>R: write if unchanged ✓
  S-->>B: done, with Ana's soup included
```

`casTab(doc, prevRaw)` replaces the stored value only if it's still byte-for-byte what was
read. On Redis that check-and-write is a small Lua script, so nothing can slip in between.
The random pause stops losing writers from colliding again in step. After twelve attempts
it gives up and says so.

New codes use the same primitive: *write this only if the key is free*.

Writing a new endpoint means writing the edit and nothing else:

```js
await updateTab(req, res, (tab) => {
  const item = tab.items.find((i) => i.id === itemId);
  if (!item) return { status: 404, error: "Item not found." };
  if (nothingChanged) return { skipWrite: true };   // don't make every phone repaint
  item.claimedBy.push(person);
});
```

The function can run more than once, so keep slow or expensive work out of it. That's why
a photo is read *before* the loop starts.

## Staying in sync

Each phone asks for the document every 2.5 seconds and repaints only when `version` has
changed. Polling stops while the page is hidden.

WebSockets would be faster, and would need a server that stays up, reconnection logic, and
somewhere to fan messages out. A dinner lasts an hour, has five phones, and nobody notices
two seconds. Your own taps appear instantly because the page updates first and rolls back
if the server refuses.

One surprise: opening a trip is how you join it, so `GET /api/trips/:id` can write. It
does so once per person per device, through the same loop, and a test makes sure later
polls don't.

## Who you are

First visit: the server sets `cc_sid`, a random 128-bit id in an `HttpOnly` cookie, and
creates an empty session. Type your name and it's stored on that session. From then on a
claim uses the session's name, not one sent by the browser.

That stops accidents, not impostors. Anyone can type any name, and the host mode assigns
items to others on purpose. [SECURITY.md](../SECURITY.md) is blunt about what this means.

Accounts exist in the code and are **off**. They add trip history across devices and saved
bank details, in the iOS app only. [iOS](ios.md#accounts) explains switching them on.

## Reading a receipt

[`receipts.js`](../lib/receipts.js) sends the photo to a vision model with a JSON schema,
so it returns data rather than prose: merchant, currency, lines with quantities, subtotal,
tax and total.

1. The browser shrinks the photo to about 4 megapixels. The budget is total pixels, not the
   longest edge: a supermarket receipt is a metre of paper, and limiting its length
   squeezes the text until nobody can read it.
2. The server checks that it really is an image before spending a request on it.
3. Gemini reads it if there's a Gemini key, otherwise Claude. With neither, you get a
   sample receipt.
4. Each try has a time limit. If Gemini's quick model is busy, slow or out of quota, a
   second model gets a turn, and if that fails too the app says the reader is busy.
   Telling people their photo is bad when it isn't is the worst possible error message.
5. "3 × Cerveza" becomes three items whose prices sum to the printed line.

This server never stores the photo.

Everything the model returns is untrusted. A receipt can have anything printed on it, so
quantities are capped, the currency symbol is stripped of markup and names are escaped.

To add a provider, write a function that takes base64 and a media type and returns the
same shape, then add it to `PROVIDER` and `parseReceiptImage`.

## Exchange rates

Rates come from [open.er-api.com](https://www.exchangerate-api.com/docs/free), which is
free and needs no key. They're cached for six hours. When a receipt is added its rate is
**written onto the receipt** and not looked up again. Otherwise the amount you agreed on
Monday would drift by Friday.

If the lookup fails, the receipt is saved without a rate, left out of the totals, and
flagged on screen until someone types one. Changing the trip's currency reprices
everything.

## The browser side

The whole client is one `state` object, functions that turn it into HTML strings, and
`render()`.

```
tap → change state → render() → innerHTML = view(state) → bind listeners
```

Replacing everything each time is simple and quick enough for a receipt. It costs three
things, all handled in [`core.js`](../public/core.js):

- **Focus.** `render()` notes the focused control and the caret, and restores them. A
  control that should keep focus needs an `id` or a `data-fk`.
- **Screen readers.** The page isn't a live region, or every tap would read out the whole
  bill. `announce()` speaks one sentence instead.
- **Escaping.** There's no framework doing it, so anything from a person or a photo goes
  through `esc()`.

The bottom bars render into `#dock`, outside the receipt. The receipt is rotated and
clipped, and a `position: fixed` element inside a transformed parent isn't fixed at all.

### The iOS app

[`bridge.js`](../public/bridge.js) is where the app and the website part ways. The app
bundles `public/` and talks to your server by absolute URL. Haptics, sharing, push and
deep links go through the bridge and quietly do nothing on the web.

## Tests

```bash
npm test
```

| File | Covers |
|---|---|
| `split.test.mjs` | The maths, including random mixed-currency trips that must always balance |
| `api.test.mjs` | The real server over HTTP: simultaneous claims, a whole trip, renames, what must never be sent |
| `push.test.mjs` | Notifications reach the right person's phone and nobody else's |
| `apple-signin.test.mjs` | Identity tokens that should be refused are refused |
| `strings.test.mjs` | Every piece of text the code asks for exists |

There are no browser tests. Drive UI changes by hand.

## Where it would strain

Worth knowing before you build on it:

- **Admin and push read everything.** Both use Redis `KEYS` followed by `MGET`. Fine for
  thousands of documents, wrong for millions. Add an index first.
- **A trip is sent whole on every poll.** Hence the limits of 200 receipts and 300 lines.
- **Push is best effort.** It's sent after the response, and some serverless hosts freeze a
  function at that point. Recording the payment never depends on it.
- **No rate limiting.** See [SECURITY.md](../SECURITY.md).
- **Single bills always use two decimals.** Trips handle yen and dinars correctly.
- **Error messages from the server are in English** while the interface is in Spanish.
