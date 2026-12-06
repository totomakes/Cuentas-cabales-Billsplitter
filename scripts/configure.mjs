/**
 * Point the project at your own domain and Apple account, in one go.
 *
 *   npm run configure -- --domain split.mysite.com --email help@mysite.com \
 *     --beta beta.split.mysite.com --bundle com.mysite.split --team ABCDE12345
 *
 * Every option is optional; only what you pass is changed. It replaces the
 * placeholders this repository ships with, so run it once on a fresh clone.
 * Secrets never go through here: those belong in .env.
 */
import fs from "node:fs";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    domain: { type: "string" },
    beta: { type: "string" },
    email: { type: "string" },
    bundle: { type: "string" },
    team: { type: "string" },
  },
});

const CHECKS = {
  domain: /^[a-z0-9.-]+\.[a-z]{2,}$/i,
  beta: /^[a-z0-9.-]+\.[a-z]{2,}$/i,
  email: /^[^\s@"<>]+@[^\s@"<>]+\.[a-z]{2,}$/i,
  bundle: /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/,
  team: /^[A-Z0-9]{10}$/,
};
for (const [key, value] of Object.entries(values)) {
  if (!CHECKS[key].test(value)) {
    console.error(`--${key} doesn't look right: ${value}`);
    process.exit(1);
  }
}
if (!Object.keys(values).length) {
  console.error("Nothing to do. Pass at least one of --domain --beta --email --bundle --team.");
  process.exit(1);
}

const ENTITLEMENTS = "ios/App/App/App.entitlements";
const PBXPROJ = "ios/App/App.xcodeproj/project.pbxproj";

// beta before domain: the beta placeholder contains the production one.
const PLAN = [
  ["beta", "beta.split.example.com", ["public/bridge.js", ENTITLEMENTS]],
  ["domain", /(?<!beta\.)split\.example\.com/g, ["public/index.html", "public/bridge.js", ENTITLEMENTS]],
  ["email", "support@example.com", ["public/privacidad.html", "public/soporte.html"]],
  ["bundle", "com.example.cuentascabales", [
    "capacitor.config.json", PBXPROJ, "lib/app.js", "lib/auth.js", "lib/push.js", "test/apple-signin.test.mjs",
  ]],
  ["team", 'DEVELOPMENT_TEAM = "";', [PBXPROJ], (v) => `DEVELOPMENT_TEAM = ${v};`],
];

for (const [key, from, files, wrap = (v) => v] of PLAN) {
  if (!values[key]) continue;
  for (const file of files) {
    const before = fs.readFileSync(file, "utf8");
    const after = before.replaceAll(from, () => wrap(values[key]));
    if (after === before) console.warn(`  ${file}: placeholder for --${key} not found (already configured?)`);
    else { fs.writeFileSync(file, after); console.log(`  ${file}: ${key} set`); }
  }
}
if (values.team) console.log(`\nAlso set APPLE_TEAM_ID=${values.team} on your server so shared links open the app.`);
