# Contributing

Bug reports, fixes and translations are all welcome. For anything large, open an issue
first so nobody builds something that won't fit.

## Setup

```bash
npm install
npm run dev
```

Open <http://localhost:4177>. No keys needed: without one, scanning returns a sample
receipt. `npm run dev` restarts the server when its files change. There is no build step, so for
anything in `public/` just reload the page.

```bash
npm test
```

The tests use in-memory storage, ignore your `.env` and need no network.

## What to keep in mind

**Money is integers.** Do the arithmetic in minor units (cents) and divide with
`allocate()`. If a change can make shares stop adding up to the bill, it's a bug, so add
a test. [Split math](docs/split-math.md) explains why.

**Every write goes through `updateTab` or `updateTrip`.** They make simultaneous taps
safe. Reading a document and saving it back yourself will lose somebody's claim.
[Architecture](docs/architecture.md#two-people-tapping-at-once) has the story.

**No new dependencies without a good reason.** The server has two, Express and the
Anthropic SDK; the rest of the list is the iOS shell. The browser has none.

**Escape everything.** Views are template strings. Anything that came from a person or a
photo goes through `esc()`.

**Copy lives in `public/strings.js`.** Don't put user-facing text in the views.
[Translating](docs/translating.md) covers it.

**Try it on a phone width and a tablet width.** Check 320 px, 390 px and 820 px, with
the keyboard open if you touched a form.

**Comments say why.** The code already says what.

## Pull requests

Keep each one to a single change, include a screenshot if it shows, and make sure
`npm test` passes. By contributing you agree that your work is released under the
[MIT licence](LICENSE).
