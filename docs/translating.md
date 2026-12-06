# Translating

The interface text is in [`public/strings.js`](../public/strings.js): one object, grouped by
screen. Change it and you've translated most of the app.

## Replace the language

Edit the values and leave the keys alone.

```js
// before
gateSubmit: "Soy yo →",
removeMemberTitle: (name) => `¿Quitar a ${name} de este viaje?`,

// after
gateSubmit: "That's me →",
removeMemberTitle: (name) => `Remove ${name} from this trip?`,
```

Some values are functions, because languages disagree about word order and plurals. Change
the sentence inside freely. Just use every argument you're given.

A few contain HTML such as `<b>` or `<br />`. Keep the tags balanced.

## Or support several

Every view reads from `S`, so choosing a language is one line at the end of the file:

```js
const EN = { /* the same keys */ };
export const S = (navigator.language || "").startsWith("es") ? ES : EN;
```

`npm test` checks that the keys the code uses exist. It reads the file in Node, so if you
choose by `navigator.language` as above, test each language object in turn.

## The rest

These live elsewhere:

| What | Where |
|---|---|
| Date format | `locale` in `strings.js` |
| Currency names | `CURRENCIES` in `public/currency.js` |
| Page title, description, `lang` | `public/index.html` |
| Support and privacy pages | `public/soporte.html`, `public/privacidad.html` |
| Notifications | `notifyPayment` and `notifyTripClosed` in `lib/push.js` |
| The sample bill and sample trip | `DEMO_PARSE` in `lib/receipts.js`, `DEMO_RECEIPTS` in `lib/trips.js` |
| Camera permission text | `ios/App/App/Info.plist` (already English) |
| Error messages from the server | `lib/*.js` (already English) |

That last row is a known gap: a Spanish interface that sometimes shows an English error.
The tidy fix is for the server to return an error *code* and `strings.js` to hold the
sentence. It would make a good first contribution.

## Check it

Longer languages break layouts. Look at the main buttons, the bar at the bottom and the
host's name chips at 320 px wide.

Keep the voice if you can: short, dry, no exclamation marks.
[More on that](design.md#voice).
