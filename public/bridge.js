/*
 * The one place the app differs from the website.
 *
 * Everything else in `public/` is shared byte-for-byte between the browser and
 * the iOS binary, which is the whole point of the Capacitor approach: a server
 * change reaches the app instantly, and only a client change needs an App Store
 * update. So native capability is not sprinkled through the views — it is
 * funnelled through here, and every function no-ops safely on the web.
 *
 * Nothing in this file may throw. A missing plugin, a denied permission or an
 * old iOS version must degrade to "the website's behaviour", never to a broken
 * screen.
 */

const Cap = globalThis.Capacitor;

/** True only inside the iOS/Android binary. */
export const isNative = Boolean(Cap?.isNativePlatform?.());
// Set at module scope, not inside initNativeShell(): that runs after the first
// /api/me round-trip, so the tab bar painted completely unstyled for the
// duration of a cold network call.
if (isNative) document.documentElement.classList.add("is-native");

/**
 * Which API this build talks to.
 *
 * The website is always same-origin (""), so nothing about it changes. The app
 * bundles its own copy of these files and must name an absolute origin — and
 * which one is exactly the beta-vs-production split the web can use:
 * a TestFlight build points at the beta API (isolated test data), the App Store
 * build points at production. `npm run ios:beta` / `ios:prod` flip the target
 * below and re-sync, so it is one word in one place rather than a scattered
 * environment variable.
 */
const NATIVE_API = {
  beta: "https://beta.split.example.com",
  prod: "https://split.example.com",
};
const NATIVE_TARGET = "prod"; // flipped by the ios:beta / ios:prod scripts

export function apiBase() {
  if (globalThis.CC_API_BASE) return globalThis.CC_API_BASE; // escape hatch for testing
  if (!isNative) return "";                                   // the website, unchanged
  return NATIVE_API[NATIVE_TARGET] || NATIVE_API.beta;
}

/**
 * The origin to put in a link someone else will open.
 *
 * Inside the app location.origin is "capacitor://localhost", so every share
 * sheet and copy-link was handing friends a URL that resolves nowhere. Links
 * must always point at the public site, whichever shell built them.
 */
export function webBase() {
  if (!isNative) return location.origin;      // the website, unchanged
  return NATIVE_API[NATIVE_TARGET] || NATIVE_API.prod;
}

const plugin = (name) => Cap?.Plugins?.[name];

/**
 * A tap you can feel.
 *
 * `navigator.vibrate` does nothing at all in WKWebView, so the haptics the
 * claim flow relies on were silently dead in the app — the one place a physical
 * response matters most, since people are tapping down a list without looking.
 */
export function tap(style = "light") {
  try {
    const H = plugin("Haptics");
    if (isNative && H) {
      H.impact({ style: style === "medium" ? "MEDIUM" : "LIGHT" });
      return;
    }
    navigator.vibrate?.(style === "medium" ? 12 : 8);
  } catch { /* haptics are a courtesy, never a requirement */ }
}

/** A short success buzz — used when something is finally settled. */
export function tapSuccess() {
  try {
    const H = plugin("Haptics");
    if (isNative && H) H.notification({ type: "SUCCESS" });
    else navigator.vibrate?.([10, 40, 10]);
  } catch { /* ignore */ }
}

/**
 * Share a link.
 *
 * `navigator.share` already works inside WKWebView, so the web path is kept as
 * the primary; the native plugin is only a fallback for the cases where the
 * WebView refuses (no user-gesture attribution, mostly).
 */
export async function shareNative(title, text, url) {
  try {
    if (navigator.share) { await navigator.share({ title, text, url }); return true; }
    const S = plugin("Share");
    if (isNative && S) { await S.share({ title, text, url }); return true; }
  } catch { /* cancelled or unsupported — the caller falls back to copying */ }
  return false;
}

/** Durable key/value that survives reinstalls better than localStorage. */
export async function remember(key, value) {
  try {
    const P = plugin("Preferences");
    if (isNative && P) { await P.set({ key, value: String(value) }); return; }
    localStorage.setItem(key, String(value));
  } catch { /* private mode, or storage full */ }
}

export async function recall(key) {
  try {
    const P = plugin("Preferences");
    if (isNative && P) return (await P.get({ key }))?.value ?? null;
    return localStorage.getItem(key);
  } catch { return null; }
}

/**
 * Chrome that only exists on a phone: status-bar tint, keyboard behaviour, and
 * hiding the splash once the first view has actually rendered.
 */
export async function initNativeShell() {
  if (!isNative) return;
  try {

    const Status = plugin("StatusBar");
    // What sits behind the status bar is the felt backdrop (#142019), not the
    // cream receipt — the paper is inset below it. DARK = light glyphs.
    await Status?.setStyle?.({ style: "DARK" });

    const Keyboard = plugin("Keyboard");
    // The WebView must shrink when the keyboard opens. This was "none" plus
    // scroll disabled, on the reasoning that the web build already lifts its
    // fixed bars via visualViewport. With neither a resize nor a scroll,
    // anything under the keyboard is unreachable — most visibly on an
    // iPad running an iPhone-only build, where the letterboxed window left the name gate's submit button
    // under the keyboard with no way to reach it.
    await Keyboard?.setResizeMode?.({ mode: "native" });
    // Shrinking the page also lifts the total bar and the tab bar, and together
    // they covered the very field being typed in. Neither is useful while typing.
    const root = document.documentElement;
    Keyboard?.addListener?.("keyboardWillShow", () => root.classList.add("kb-open"));
    Keyboard?.addListener?.("keyboardDidShow", () => {
      const el = document.activeElement;
      if (el?.matches?.("input, textarea")) el.scrollIntoView({ block: "nearest" });
    });
    Keyboard?.addListener?.("keyboardWillHide", () => root.classList.remove("kb-open"));

    const Splash = plugin("SplashScreen");
    await Splash?.hide?.();
  } catch { /* every one of these is cosmetic */ }
}

/**
 * Push registration.
 *
 * Returns the APNs token, or null if the person says no. Declining is a normal
 * outcome, not an error: the app has to stay fully usable without notifications.
 */
export async function registerForPush(onToken, onOpenTrip) {
  if (!isNative) return null;
  const Push = plugin("PushNotifications");
  if (!Push) return null;
  try {
    let perm = await Push.checkPermissions();
    if (perm.receive === "prompt" || perm.receive === "prompt-with-rationale") {
      perm = await Push.requestPermissions();
    }
    if (perm.receive !== "granted") return null;

    Push.addListener("registration", (t) => onToken?.(t.value));
    Push.addListener("registrationError", (e) => console.error("push registration failed", e));
    await Push.register();
    return true;
  } catch (err) {
    console.error("push unavailable", err);
    return null;
  }
}

/**
 * Links that belong to us.
 *
 * The entitlement claims both domains and the server publishes a matching AASA,
 * but until something listens for `appUrlOpen` the code in the URL is simply
 * discarded and the app opens on its home screen. That makes having the app
 * WORSE than not having it — every /t/CODE a friend shares would dead-end.
 * `getLaunchUrl()` covers the cold-start case, where the event fires before any
 * listener is attached.
 */
export async function bindDeepLinks(onPath) {
  if (!isNative) return;
  const A = plugin("App");
  if (!A) return;
  const toPath = (url) => {
    try { return new URL(url).pathname; } catch { return ""; }
  };
  const handle = (url) => {
    const p = toPath(url);
    if (/^\/(t|tr)\/[A-Za-z0-9]{4,6}$/.test(p)) onPath?.(p);
  };
  try {
    A.addListener("appUrlOpen", (ev) => handle(ev?.url || ""));
    const launch = await A.getLaunchUrl();
    if (launch?.url) handle(launch.url);
  } catch { /* deep links are a bonus, never load-bearing */ }
}

/**
 * Attached on every launch, independent of permission state: a cold start FROM
 * a notification tap fires this before any permission flow could run, and the
 * plugin does not buffer it.
 */
export function bindPushTaps(onOpen) {
  if (!isNative) return;
  const Push = plugin("PushNotifications");
  if (!Push) return;
  try {
    Push.addListener("pushNotificationActionPerformed", (ev) => {
      const data = ev?.notification?.data || {};
      if (data.tripId) onOpen?.("trip", data.tripId);
      else if (data.tabId) onOpen?.("tab", data.tabId);
    });
  } catch { /* ignore */ }
}

/** Native sign-in lives in the app only; the web shows an explanatory note. */
export function canSignIn() {
  return isNative;
}
