# The iPhone and iPad app

The app is the website's own files inside a native shell, built with
[Capacitor](https://capacitorjs.com). There's no second codebase. What the shell adds:
haptics, notifications, links that open the app, and a tab bar.

The files in `public/` are **bundled into the app**. Server changes reach it immediately.
Changes to anything in `public/` need a new build.

## You need

- A Mac with Xcode
- Your server [deployed](self-hosting.md) over HTTPS, since a build talks to it by absolute URL
- To run it in the simulator: nothing else
- To run it on a device or publish it: a paid Apple Developer account. A free one can't
  sign an app that uses push, associated domains or Sign in with Apple, and this project
  declares all three

## Build it

Set your details once. `--beta` is optional, for a [test server](self-hosting.md#a-test-environment).

```bash
npm run configure -- --domain split.yoursite.com --beta beta.split.yoursite.com --bundle com.yoursite.split --team ABCDE12345
```

Copy the web files in, choosing which server the build talks to:

```bash
npm run ios:prod
```

```bash
npm run ios:open
```

Then press Run in Xcode. Repeat `ios:prod` (or `ios:beta`) after any change in `public/`.

The target is fixed at build time on purpose. A test build shouldn't be one switch away from
writing to people's real bills. If you don't have a beta server, don't use `ios:beta`.

## Server settings

| Variable | What it does |
|---|---|
| `APPLE_TEAM_ID` | Makes shared links open the app. Without it the association file returns 404 |
| `APPLE_BUNDLE_ID` | Your bundle id, if you didn't run `configure` |
| `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY` | Turn on notifications. All three are required |
| `APNS_BUNDLE_ID` | Your bundle id, if you didn't run `configure` |
| `APNS_ENV` | `sandbox` (default) for builds run from Xcode, `production` for TestFlight and the App Store |

### Links that open the app

With `APPLE_TEAM_ID` set, the server publishes `/.well-known/apple-app-site-association`.
After that a `/t/CODE` or `/tr/CODE` link opens the app for people who have it and the
website for everyone else. Check yours:

```bash
curl https://split.yoursite.com/.well-known/apple-app-site-association
```

Apple caches that file, so a change can take a while to show.

### Notifications

Create an APNs key in your Apple developer account, and put the contents of the `.p8` file
in `APNS_KEY` as one line with `\n` where the line breaks were. **Never commit that file.**
`.gitignore` already excludes `*.p8`.

There are two notifications: someone recorded a payment to you, and someone closed your
trip. They go only to phones that opened *that trip* under *that name*. The app doesn't ask
for permission when the server can't send any.

If nothing arrives, check `APNS_ENV` first. A TestFlight build with `sandbox` fails silently
from the user's side, and the server logs the rejection.

## Accounts

Off by default, and the app is complete without them. Turning them on adds Sign in with
Apple, trip history across devices, and a place to keep your bank details to send to
friends.

1. Enable **Sign in with Apple** for your bundle id in your Apple developer account.
2. Set `ACCOUNTS_ENABLED = true` in [`public/account.js`](../public/account.js).
3. Run `npm run ios:prod` and complete a real sign-in **on a device**. The simulator isn't
   enough proof.
4. Update the privacy page. You now store an Apple identifier, an email when Apple shares
   one, and bank details if people type them, as plain JSON in your database.

Deleting an account from inside the app is built in.

Google sign-in is half there: the server verifies tokens once `GOOGLE_CLIENT_ID` is set, but
the app has no button for it.

If you don't want accounts at all, you can remove the Sign in with Apple entitlement from
`ios/App/App/App.entitlements`.

## Before you submit to the App Store

- [ ] Use your own name and icon. [Why](../TRADEMARKS.md), and [where they are](design.md#making-it-yours)
- [ ] Test on an **iPad**, in both orientations and with the keyboard open. Reviewers do
- [ ] Open `/privacidad` and `/soporte` on your server and make them true. The listing needs both
- [ ] Screenshots show exactly what's in the build
- [ ] App Privacy answers match what your server stores
- [ ] Check the camera and photo prompts in `Info.plist`. They're in English
- [ ] `APNS_ENV=production` on the server
- [ ] Give the reviewer a code for a bill that already has items on it
