# Store rating requests (iOS and Android)

OpenDraft occasionally asks for a store rating in the iOS and Android apps.

## How it asks

The request is the platform's own sheet, never a dialog of ours:

| Platform | API | Native code |
|----------|-----|-------------|
| iOS | `SKStoreReviewController requestReviewInScene:` | `ios_request_review` in `src-tauri/gen/apple/Sources/opendraft/FileHelpers.m` |
| Android | Google Play In-App Review (`com.google.android.play:review`), in the Play bundle only | `MainActivity.requestReview` in `src-tauri/android-src/MainActivity.kt`, which calls `src-tauri/android-src/play/PlayReview.kt` |

Both are reached through one Tauri command, `request_store_review`
(`src-tauri/src/lib.rs`). It answers `true` when a request was made. The
platform decides whether anything is actually shown and never says which way it
went, so `true` means "asked", not "the sheet appeared".

The APKs on GitHub Releases carry no Play library (issue #459, `docs/RELEASE.md`
"Android: the Play bundle and the GitHub APKs"). There the command answers
`true` without asking anything: nothing could ever show, and counting the
request as made stops the app from retrying.

### Why there is no "Enjoying OpenDraft?" question first

- Apple guideline 5.6.1 asks apps to use the system API instead of a custom
  rating prompt.
- Both stores forbid sending only happy users to the rating and unhappy ones
  elsewhere. A sentiment gate in front of the sheet would be exactly that.

## When it asks (`frontend/src/services/storeReview.ts`)

All of these must hold, checked by `shouldRequestReview`:

- at least 4 launches and 5 days since first launch;
- 1 export or screenplay edits saved on 2 distinct local calendar days since
  the last request;
- no earlier request for this app version;
- at least 90 days since the last request, and no more than 3 requests ever.

## Staying out of the writer's way

The sheet covers the app, so it waits for a quiet moment:

- It is first considered 4 seconds after an export or after returning from the
  editor to a project screen. Leaving the project screen cancels that opportunity,
  unless an export is made meanwhile: that takes the wait over, since an export
  is a good moment anywhere.
- It goes out only when nothing has been typed, tapped or scrolled for 4
  seconds and none of OpenDraft's dialogs or menus is open. While the writer is
  busy it looks again every 3 seconds, and after a minute it gives up. Nothing
  is marked as asked then, so the next eligible opportunity tries again.
- A hidden page counts as busy, not done: on Android the share chooser is
  another activity and the page reports hidden until it closes, so the request
  waits for it rather than giving up.
- While the native side reports the app covered (below), it keeps trying
  within the same minute, so the request goes out once the share sheet closes.
- The native side declines while something covers the app: on iOS a presented
  view controller (the export's share sheet, still open), on Android another
  window in front (the share chooser). The command then answers `false`, and
  again nothing is counted.
- Getting a backed-up original back (`SourceBackupRecovery`) is not an export
  for this purpose: `saveFile(…, { countsAsExport: false })`.

A failed request is logged to the console and never shown to the writer.

## Privacy

OpenDraft promises no tracking. The counters (`opendraft.storeReview.v1` in
localStorage) include launches, exports, qualifying calendar days, and when
and on what version the app last asked. They stay on the device.

## Rate OpenDraft…

On iOS and Android, **Help → Rate OpenDraft…** and **Settings → General → About Open Draft**
open the store through the platform opener. iOS opens the App Store's review
form and Android opens the Google Play listing.

## Release wiring

- The Play review library is added to the generated Android project by the
  "Configure Android dependencies" step in `.github/workflows/release.yml` and,
  for local builds, by `test-script/android_fold_build.py`. Keep the version in
  step in both; `test_android_fold_build.py` checks it.
- StoreKit is linked automatically by the `#import <StoreKit/StoreKit.h>` in
  `FileHelpers.m`.

## Testing it

- Logic: `cd frontend && npx vitest run src/services/storeReview.test.ts`.
- iOS: in a development build (the simulator, or a debug build on a device)
  StoreKit shows the sheet every time it is asked, so the wiring can be seen
  there; it never appears in TestFlight. `rating request skipped` in the log
  means the app was behind another one or something covered it.
- Android: Play shows the real sheet only for an install from Play (use an
  internal testing track). On a sideloaded build `requestReviewFlow` fails and
  `MainActivity` logs `review flow unavailable` under the `OpenDraft` tag.
