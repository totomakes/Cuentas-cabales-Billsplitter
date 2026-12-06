<div align="center">

# Cuentas Cabales

**Photograph the bill. Everyone taps what they had. It adds up to the cent.**

No accounts. No install. Just a four-letter code.

[![tests](https://github.com/totomakes/Cuentas-cabales-Billsplitter/actions/workflows/test.yml/badge.svg)](https://github.com/totomakes/Cuentas-cabales-Billsplitter/actions/workflows/test.yml)
[![MIT](https://img.shields.io/badge/licence-MIT-2e7d4f)](LICENSE)
[![Node 22+](https://img.shields.io/badge/node-22%2B-142019)](package.json)

[Español](README.es.md) · [Guide](docs/guide.md) · [Architecture](docs/architecture.md) · [Design](docs/design.md) · [API](docs/api.md) · [Self-hosting](docs/self-hosting.md) · [iOS](docs/ios.md)

<a href="https://totomakes.github.io/Cuentas-cabales-Billsplitter/docs/tutorial/"><img src="docs/tutorial/tutorial-en.webp" alt="Animation: a bill is photographed, three friends join with a code and tap what they had, the last unclaimed dish is found, and everyone's share adds up. Then a trip is settled." width="100%"></a>

**[▶ Watch it full size](https://totomakes.github.io/Cuentas-cabales-Billsplitter/docs/tutorial/)** · 49 seconds, no sound · [MP4](docs/tutorial/tutorial-en.mp4)

</div>

*Cuentas cabales* is what you say in El Salvador when the numbers come out exactly right:
nobody short, nobody over. This is a small web app that gets a table of friends there
before the waiter comes back, with an iPhone and iPad app built from the same code.

The interface is in Spanish. The code, comments and docs are in English.
[Translating it](docs/translating.md) is mostly one file.

## Try it

You run your own copy, with your own key. It takes about two minutes and needs
[Node 22 or newer](https://nodejs.org). There's no database and no build step.

**1. Start it.** This part works without a key.

```bash
git clone https://github.com/totomakes/Cuentas-cabales-Billsplitter.git
```

```bash
cd Cuentas-cabales-Billsplitter && npm install && npm start
```

Open <http://localhost:4177> and tap **Ver una cuenta de ejemplo**. Open the link
it gives you in a private window, pick another name, and watch the two update each other.

**2. Add your key to scan real receipts.** Get a
[free Gemini key](https://aistudio.google.com/apikey), then make your settings file:

```bash
cp .env.example .env
```

Paste the key after `GEMINI_API_KEY=` in `.env` and restart. The key stays on your server:
it never reaches the browser, and git ignores `.env`. A Claude key works too.

**3. Use it with friends.** Phones need an address they can reach, so
[put it online](docs/self-hosting.md), for example on Vercel.

## What it does

<table>
<tr>
<td width="33%"><img src="docs/images/tab.png" alt="A bill with its code, a share button and a list of dishes"></td>
<td width="33%"><img src="docs/images/host.png" alt="One person assigning dishes to friends using coloured name chips"></td>
<td width="33%"><img src="docs/images/receipt.png" alt="A receipt in quetzales inside a trip, with a pinned exchange rate"></td>
</tr>
<tr>
<td valign="top"><b>One bill, one code.</b> Scan it or type it in, share the link, and everybody claims their own dishes. Shared plates split between whoever tapped them.</td>
<td valign="top"><b>Or one person does it all.</b> When friends won't open a link, pick a name and tap what they had. Undo is one tap.</td>
<td valign="top"><b>Trips.</b> Collect receipts for days in different currencies, note who paid each one, then settle once with a handful of payments.</td>
</tr>
</table>

- **Tax and tip follow what you ordered**, not how many people came.
- **Unclaimed items stay visible** as their own running balance, so the forgotten dessert
  doesn't quietly land on someone.
- **"3 × beer" becomes three beers**, so three people can each take one.
- **Exchange rates are pinned per receipt.** Monday's dinner doesn't change price on Friday.
- **Two people can tap at the same instant** and neither tap is lost.

The [guide](docs/guide.md) walks through every screen.

## Website or iPhone app?

They're the same product. Same screens, same maths, same server, and a code made in one opens
in the other. Nobody at the table needs the app: one person can have it and the rest join
from a link.

| | Website | iPhone and iPad app |
|---|---|---|
| Get it | Open a link, on any phone or computer | Install it |
| Scan, claim, split, trips | Yes | Yes |
| Shared links | Open in the browser | Open in the app |
| Getting around | One page, reached with a code | Tabs for Home, Trips and You |
| Recent activity across your trips | No | Yes |
| Notifications | No | When someone pays you back or closes a trip |
| Feel | Browser | Haptics, no browser bars |
| Updates | As soon as you deploy | Server changes at once, screen changes with a new build |
| Works offline | No | No |
| To publish your own | Any Node host | A Mac, Xcode and a paid Apple Developer account |

The app is this repository's `public/` folder in a [Capacitor](https://capacitorjs.com) shell,
so there's no second codebase. [More about the app](docs/ios.md).

## How it works

```mermaid
flowchart LR
  P[Phones at the table] -- "tap · poll every 2.5 s" --> E[Express API]
  A[iPhone / iPad app<br/>same files, native shell] --> E
  E -- photo --> O[Gemini or Claude<br/>returns line items]
  E -- rate, once per receipt --> F[open.er-api.com]
  E <-- "one JSON document per bill<br/>compare-and-set writes" --> R[(Redis · files · memory)]
```

Two decisions explain most of the code.

**A bill is one JSON document.** Every change reads it, edits it and writes it back only
if nobody else got there first, and tries again if they did. There are no tables, joins
or migrations.

**Money is whole cents.** Amounts are divided with the largest-remainder method, so shares
always sum to the bill. The trip and receipt maths is one file,
[`public/split.js`](public/split.js), that runs unchanged in the browser and on the server.

Views are template strings and the browser loads the source files as they are. What you
read in `public/` is what runs.

| Path | What's there |
|---|---|
| [`lib/app.js`](lib/app.js) | Server: sessions, single bills, admin |
| [`lib/trips.js`](lib/trips.js) | Trips, receipts, payments |
| [`lib/store.js`](lib/store.js) | Redis, file and in-memory storage behind one interface |
| [`lib/receipts.js`](lib/receipts.js) | Photo in, line items out |
| [`public/split.js`](public/split.js) | All the division, and who pays whom |
| [`public/tab.js`](public/tab.js), [`trip.js`](public/trip.js) | The two main screens |
| [`public/style.css`](public/style.css) | The whole look, tokens at the top |
| [`public/bridge.js`](public/bridge.js) | Where the app and the website differ |
| [`ios/`](ios) | The Capacitor Xcode project |
| [`docs/tutorial/`](docs/tutorial) | The animation above, and how it's made |

## Make it yours

| I want to… | Read |
|---|---|
| Put it on my own domain | [Self-hosting](docs/self-hosting.md) |
| Ship the iPhone and iPad app | [iOS](docs/ios.md) |
| Change the language | [Translating](docs/translating.md) |
| Change the look, or borrow it | [Design](docs/design.md) |
| Use only the maths in my project | [Split math](docs/split-math.md#using-it-elsewhere) |
| Build another client | [API](docs/api.md) |

## Know before you host it

Anyone with a bill's code can read it and change it. That's deliberate, since it's why
joining takes two seconds, but four characters can be guessed and **this code has no rate
limiting**. It's fine for friends. Read [SECURITY.md](SECURITY.md) before opening it to
the public.

It also never moves money. It works out who owes whom, and you pay each other however you
normally do.

## Contributing

Fixes, ideas and translations are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

The code is [MIT](LICENSE). The name, wordmark and icon are [reserved](TRADEMARKS.md).
The typefaces, [Anton](https://fonts.google.com/specimen/Anton) and
[IBM Plex Mono](https://fonts.google.com/specimen/IBM+Plex+Mono), load from Google Fonts
under the SIL Open Font License.

Made in El Salvador by BuruLabs.
