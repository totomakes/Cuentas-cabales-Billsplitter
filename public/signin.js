/*
 * Native sign-in.
 *
 * The account screen offers two buttons; only one of them can be honoured today.
 * That asymmetry is the whole design of this file: Apple's sheet is real native
 * code that exists in the binary, Google's needs an OAuth client that has not
 * been created yet, and pretending otherwise would mean a button that appears to
 * work and produces no account.
 *
 * The contract with the caller is a result object, never an exception:
 *
 *     { ok: true,  user }              signed in; `user` is the server's record
 *     { ok: false, reason: "..." }     everything else, cancelling included
 *
 * Cancelling is the single most likely outcome of tapping "Continue with Apple"
 * — people open the sheet to see what it wants and then think better of it. It
 * is a decision, not a failure, so it comes back as a plain reason and the
 * screen has nothing to apologise for.
 *
 * Like `bridge.js`, nothing here may throw. A build without the plugin, an iOS
 * that refuses, a server that is down: all of them resolve to a reason.
 */

import { isNative } from "./bridge.js";
import { api } from "./core.js";

/*
 * Reached through `Capacitor.Plugins` rather than an npm import for the same
 * reason as every other native capability here: `public/` is served as plain ES
 * modules with no bundler in front of it, and the native bridge publishes each
 * registered plugin under its `jsName` at runtime. The npm package is installed
 * so that `cap sync` pulls the pod into the Xcode project — the JavaScript half
 * of it is never loaded.
 */
const applePlugin = () => globalThis.Capacitor?.Plugins?.SignInWithApple;

/**
 * Which providers this build can actually complete.
 *
 * The web reports both false — the account screen already explains that in
 * words, and this is the fact behind that sentence rather than a second opinion
 * about it.
 */
export function signInAvailable() {
  try {
    return { apple: Boolean(isNative && applePlugin()), google: false };
  } catch {
    // A Capacitor global that is somehow half-initialised is still "no".
    return { apple: false, google: false };
  }
}

/*
 * Apple hands cancellation back as an ASAuthorizationError, and the plugin
 * flattens it to `error.localizedDescription` before it crosses the bridge — so
 * the code (1001, canceled) survives only inside the message text. Matching on
 * it is unlovely, but the alternative is treating a shrug as a server error and
 * showing red for it.
 *
 * 1000 (unknown) is included deliberately: on a device with no Apple ID signed
 * in, and on the Simulator, a dismissed sheet surfaces as unknown rather than
 * canceled. "Nothing happened" is the honest reading of both.
 */
function looksCancelled(err) {
  const msg = String(err?.message || err || "");
  return /1001|1000|cancel/i.test(msg);
}

/**
 * Sign in with Apple.
 *
 * The identity token is passed straight to the server and then dropped. It is a
 * bearer credential with a live signature on it, so it is never logged, never
 * stored, and never put anywhere a later `render()` could read it back out.
 * The server verifies it against Apple's JWKS and answers with the user record;
 * that record is the only thing this function keeps.
 */
export async function signInWithApple() {
  const Apple = applePlugin();
  if (!isNative || !Apple) return { ok: false, reason: "unavailable" };

  let identityToken;
  try {
    /*
     * `clientId` and `redirectURI` belong to the plugin's browser fallback,
     * which this call can never reach — the `isNative` guard above is the only
     * door in, and the native side reads nothing but `scopes`. Sending invented
     * values for them would just be a lie sitting in the source.
     *
     * No `nonce`: the server does not verify one (see lib/auth.js), and a nonce
     * nobody checks is decoration, not a defence. It belongs here the day the
     * server starts binding it.
     */
    const res = await Apple.authorize({ scopes: "name email" });
    identityToken = res?.response?.identityToken;
  } catch (err) {
    return { ok: false, reason: looksCancelled(err) ? "cancelled" : "failed" };
  }

  if (typeof identityToken !== "string" || !identityToken) {
    // An authorization that came back without a token is not something the
    // person did wrong, and there is nothing to send.
    return { ok: false, reason: "no-token" };
  }

  try {
    /*
     * Through the app's own `api()` helper on purpose: it is the single seam
     * that knows the API base for this build (beta or production) and carries the
     * `cc_sid` cookie, and the session cookie is the entire point — signing in
     * *binds* this device's session to the account rather than replacing it.
     *
     * Apple returns `givenName`/`familyName` on the very first authorization
     * only. They are not forwarded: the server takes identity from the token's
     * own claims and ignores fields sent alongside it, by design.
     */
    const body = await api("/api/auth/apple", {
      method: "POST",
      body: JSON.stringify({ identityToken }),
    });
    identityToken = null; // handed over; nothing here needs it again

    const user = body?.user;
    if (!user) return { ok: false, reason: "failed" };
    return { ok: true, user };
  } catch (err) {
    identityToken = null;
    // `api()` already turns a non-2xx into the server's own sentence, which is
    // written for a person to read — so it travels as the reason.
    return { ok: false, reason: err?.message || "failed" };
  }
}

/**
 * Google is not wired up.
 *
 * The server route exists and verifies tokens, but with no `GOOGLE_CLIENT_ID`
 * set it cannot check that a token was minted for *this* app — and there is no
 * OAuth client to mint one with in the first place. So there is nothing to call
 * and nothing to fake: the honest answer is that it isn't configured, and the
 * screen can say exactly that.
 */
export async function signInWithGoogle() {
  return { ok: false, reason: "not-configured" };
}
