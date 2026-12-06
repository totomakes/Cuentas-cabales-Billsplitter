# The tutorial

49 seconds, in [English](https://totomakes.github.io/Cuentas-cabales-Billsplitter/docs/tutorial/) and
[Spanish](https://totomakes.github.io/Cuentas-cabales-Billsplitter/docs/tutorial/?lang=es). The videos
are [tutorial-en.mp4](tutorial-en.mp4) and [tutorial-es.mp4](tutorial-es.mp4).

It's a web page, not a screen recording, and what's on the phones is real. `capture.mjs` runs
the app, has three browsers split a bill in it, and keeps the HTML at each step. `index.html`
plays those screens back with the app's own stylesheet. The paper receipt being scanned is
the only thing that's drawn.

Every frame is a function of time: `seek(t)` draws second `t`. So scrubbing is free, and the
video is the same page rendered one frame at a time.

| File | |
|---|---|
| `index.html` | The story, the animation and the player. To change the story, edit the lists at the top of the script |
| `screens.js` | Captured screens. Generated, don't edit |
| `capture.mjs` | Makes `screens.js` |
| `render.mjs` | Makes the video, or a single frame |

## Changing it

Open it through a server. With the repository root as the folder, any static one will do:

```bash
npx serve .
```

Then go to `/docs/tutorial/`.

If the app's screens changed, capture them again. This needs Chrome, and no keys:

```bash
npm install --no-save puppeteer-core
```

```bash
node docs/tutorial/capture.mjs
```

Amounts quoted in the captions, such as $5.22, come from the bill in `capture.mjs`. If you
change one, change the other.

To render the video you also need ffmpeg:

```bash
node docs/tutorial/render.mjs en tutorial.mp4
```
