# Design and brand

One idea, taken seriously: **the app is the receipt.** It's a strip of thermal paper lying
slightly crooked on a dark felt table, and everything on it is something a receipt printer,
a pen or a rubber stamp could have put there.

That does real work. Everyone already knows how to read a receipt, so nobody has to learn
an interface in front of their friends.

<table>
<tr>
<td width="33%"><img src="images/tab.png" alt="A bill"></td>
<td width="33%"><img src="images/name.png" alt="The name sticker"></td>
<td width="33%"><img src="images/square.png" alt="The all-square stamp"></td>
</tr>
<tr>
<td valign="top">Torn edges, dashed rules, a barcode, and a code you could read across the table.</td>
<td valign="top">"Hola, me llamo": asking for your name is a name sticker, not a sign-up form.</td>
<td valign="top">The end of a trip is a stamp. It's the only moment the app celebrates.</td>
</tr>
</table>

## Principles

1. **Nothing between you and the bill.** You're asked for a name only when something needs
   one. No sign-up, no tour, no prompt to install.
2. **The number you need is always in view.** On a phone, what you owe and what nobody has
   claimed stay at the bottom while the list scrolls.
3. **Show what's missing.** The unclaimed balance matters more than the total. It's the
   part that causes arguments.
4. **The list never moves under your thumb.** Every row keeps two lines whether or not
   anyone has claimed it, so a tap never shifts the next target.
5. **One person can do it all.** There is always a friend who won't open the link.

## Colour

| Token | | Use | Contrast on paper |
|---|---|---|---:|
| `--felt` | `#142019` | The table. Also the app icon and status bar | |
| `--paper` | `#faf6ec` | The receipt | |
| `--paper-shade` | `#f1ebdc` | Panels on the receipt | |
| `--paper-bright` | `#fffdf6` | Fields and cards | |
| `--ink` | `#1c1a16` | Text and borders. **You** are always ink | 16.1 |
| `--ink-faint` | `#6b6455` | Secondary text | 5.4 |
| `--stamp` | `#d64533` | Large amounts, the full stop in the wordmark | 4.1 |
| `--stamp-dark` | `#b23425` | Main button, small red text | 5.7 |
| `--ok` | `#2e7d4f` | Paid, settled | 4.7 |
| `--ochre` | `#c9862e` | Fills that need attention. Never text | 2.8 |

Two rules keep this readable. `--stamp` falls short of the 4.5:1 that WCAG AA asks of small
text, so it's for large type and `--stamp-dark` takes over below that. And a plain total
isn't printed in red, because a correct figure in alarm colour reads as a mistake. (A
couple of small controls, like *deshacer* and a selected name, still use `--stamp`.)

Each friend gets a colour from a fixed list (`HUES` in [`tab.js`](../public/tab.js)). It's
always paired with their initial or name, so nothing depends on telling colours apart.

## Type

| | Face | For |
|---|---|---|
| Display | **Anton** | Wordmark, codes, the amounts that matter |
| Everything else | **IBM Plex Mono** | The printer's voice. Figures line up by themselves |

Labels are small, uppercase and widely spaced. The main form fields are 16 px so iOS doesn't
zoom in on focus. The compact ones (your name, receipt details, payments) are 13 to 14 px,
so there it does.

## The wordmark

**CUENTAS** and **CABALES** both have seven letters. Stacked at one size with matched
tracking they make a solid block, closed by a red full stop: *the matter is settled*.

It's live text, not an image (`brandBlock()` in [`core.js`](../public/core.js)).

## Texture

- **Tilt.** The receipt is rotated −0.4°. Enough to feel placed, not enough to bother
  anyone.
- **Torn edge.** A zigzag `clip-path` at top and bottom.
- **Felt.** A soft radial glow and a little SVG noise.
- **Hard shadows.** Buttons sit on a solid offset shadow and drop into it when pressed.
- **Tick boxes.** `[X]` and `[ ]`, typed rather than drawn.

## Motion

Things settle, as if put down. Nothing slides in from the side.

| Moment | Movement |
|---|---|
| The receipt appears | Drops 18 px and straightens, 0.5 s, slight overshoot |
| A panel or dialog | Rises 10 to 12 px with a fade, about 0.2 s |
| Progress | The bar eases to its new width, 0.35 s |
| A finished bill | The stamp lands from 2.2× with a small bounce, 0.4 s |

Every curve is eased. The entrances and the progress bar switch off under
`prefers-reduced-motion`. On the iPhone, claiming an item also gives a light tap you can
feel.

## Voice

Terse and dry, the way a receipt would talk. Salvadoran Spanish, informal *tú*.

| Write | Not |
|---|---|
| Todos a mano | ¡Felicidades! Has saldado todas tus deudas 🎉 |
| toca si es tuyo | Haz clic aquí para reclamar este ítem |
| Aquí no hay nada | Error 404 |
| Soy yo → | Continuar |

- No exclamation marks.
- Say what happened and what to do next. Never blame the photo when the reader is busy.
- An expired link is an ordinary event, not an error.

## Small screens, large screens

One column everywhere. A receipt is narrow by nature, so it grows instead of filling.

| Width | What changes |
|---|---|
| Up to 430 px | Tighter padding, smaller link text |
| Up to 700 px | 440 px receipt with the fixed bar at the bottom |
| 700 px and up | 580 px receipt, larger type. The bar goes away if the window is tall enough, because the totals are already visible |

Safe-area insets are respected, so nothing hides under the notch or the home indicator.

## Accessibility

Done:

- The controls you use most, item rows and main buttons, are at least 44 px tall.
- Focus outlines are visible, and focus survives the page redrawing itself.
- Claiming an item announces one sentence, not the whole bill.
- Confirmations are real dialogs: focus is trapped, Escape cancels, and the safe choice is
  focused first.
- Reduced motion is honoured.

Not done, and good contributions:

- Secondary controls are small. The outlined text buttons are 24 px tall, the name pills on
  a receipt 27 px, and the × that deletes a line 40 px.
- There has been no full screen-reader audit.
- There's no dark theme.

## Making it yours

Change the tokens at the top of [`style.css`](../public/style.css) and most of the app
follows. To rename it, these are all the places:

| What | Where |
|---|---|
| Wordmark | `brandBlock()` in `public/core.js`, plus the headings in `soporte.html` and `privacidad.html` |
| Page titles and social text | `public/index.html`, `soporte.html`, `privacidad.html`, `admin.html`, `manifest.webmanifest` |
| Text in the interface | Search `public/*.js` for `cuentas cabales` |
| Web icons and social card | `favicon*`, `icon-*.png`, `apple-touch-icon.png` and `og.png` in `public/` |
| iOS name | `appName` in `capacitor.config.json`, `CFBundleDisplayName` in `ios/App/App/Info.plist` |
| iOS icon and launch screen | `ios/App/App/Assets.xcassets` |

Colours and layout are free to reuse. The name and icon [aren't](../TRADEMARKS.md), if
you're publishing.
