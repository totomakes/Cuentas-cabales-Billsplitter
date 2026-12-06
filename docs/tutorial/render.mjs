/**
 * Renders the tutorial to video. Needs Chrome and ffmpeg.
 *
 *   npm install --no-save puppeteer-core
 *   node docs/tutorial/render.mjs en out.mp4
 *   node docs/tutorial/render.mjs en still.png 24.5     one frame, at 24.5 s
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import express from "express";
import puppeteer from "puppeteer-core";

const [lang = "en", out = "tutorial.mp4", ...stills] = process.argv.slice(2);
const FPS = 30;

const app = express().use(express.static(fileURLToPath(new URL("../..", import.meta.url))));
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const page = await browser.newPage();
page.on("pageerror", (e) => { console.error(e); process.exit(1); });
await page.setViewport({ width: 1920, height: 1080 });
await page.goto(`http://127.0.0.1:${server.address().port}/docs/tutorial/?render&lang=${lang}`, { waitUntil: "networkidle0" });
await page.evaluate(() => window.ready);

if (stills.length) {
  for (const t of stills) {
    // Play up to the moment, as the video does, so a tap knows where it landed.
    await page.evaluate((t) => { for (let s = Math.max(0, t - 1); s < t; s += 1 / 30) seek(s); seek(t); }, Number(t));
    await page.screenshot({ path: stills.length > 1 ? out.replace(/(\.\w+)$/, `-${t}$1`) : out });
  }
} else {
  const ffmpeg = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
    "-c:v", "libx264", "-crf", "18", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], { stdio: ["pipe", "inherit", "inherit"] });
  const total = (await page.evaluate("DURATION")) * FPS;
  for (let f = 0; f < total; f++) {
    await page.evaluate((t) => seek(t), f / FPS);
    const shot = await page.screenshot({ type: "jpeg", quality: 96 });
    if (!ffmpeg.stdin.write(shot)) await once(ffmpeg.stdin, "drain");
    if (f % 150 === 0) console.log(`${f}/${total}`);
  }
  ffmpeg.stdin.end();
  await once(ffmpeg, "close");
}
setTimeout(() => process.exit(0), 3000).unref();
await browser.close();
process.exit(0);
