# Release Checklist

Step-by-step guide for publishing a new OpenDraft release.

---

## Automated release (recommended)

The `release.sh` script handles the entire process — version bumps, commit, and tag push (triggers CI for all platforms: macOS, Windows, Linux, Android).

```bash
./release.sh 0.4.0
./release.sh 0.5.0-beta.1   # an experimental release — see "Experimental releases" below
```

### The 2.x and 3.0 lines

`2.x` is the released version, and `main` is 3.0. `release.sh` cuts a version
from the branch of its major number when there is one, and from `main`
otherwise, so `./release.sh 2.23.0` is cut from `2.x` and
`./release.sh 3.0.0-beta.1` from `main`, whichever branch you run it on.

**Fixes.** A fix for both goes to `2.x` first, by PR into `2.x`. Then merge
`2.x` into `main` by PR, so 3.0 never lacks a 2.x fix. A command added to a
menu on `2.x` needs a place in `frontend/src/utils/menuPlan.ts` on `main` after
that merge; one without a place still shows, at the end of its menu, and
`menuPlan.test.ts` names it. `node test-script/v3/command-parity.mjs
<2.x build> <3.0 build>` opens every script format on a computer, a tablet and
a phone, and fails if a 2.x command is missing.

**The website comes from `main`** for both lines: the landing page, README,
`landing/updates.json`, and the manual the app downloads. So a release cut from
`2.x` opens two PRs. "Website and manual for vX.Y.Z" goes into `main` and moves
the download links; "Release vX.Y.Z" goes into `2.x` and keeps the version
bump. Merge both, then merge `2.x` into `main`.

**Two manuals on `main`:**

| Folder | For | On the website |
|---|---|---|
| `user-manual/` | 2.x. Every 2.x app downloads its offline manual from this folder on `main`, so it has to stay there and stay 2.x. Edit it on `2.x`. | `/user-manual/2/`, and `/user-manual/` until 3.0.0 is released |
| `user-manual-3/` | 3.x. Edit it on `main`. | `/user-manual/3/`, and `/user-manual/` from 3.0.0 on |

`deploy-manual.yml` decides which one `/user-manual/` shows from the version in
`main`'s `tauri.conf.json`, which a beta never changes. Both manuals take their
pictures from `images/`: add a new file for a 3.0 screenshot instead of
replacing one the 2.x manual shows.

**Once 3.0.0 is the latest release, `release.sh` refuses a 2.x version.** It
would become the release marked Latest and take the download links, the Docker
`:latest` tag and the store versions back to 2.x. To ship 2.x fixes after that,
`release.yml` first has to learn to publish without doing so.

### Releasing only some platforms

```bash
SKIP_PLATFORMS="android ios mas" ./release.sh 2.5.2
```

Platforms are `macos` (the three dmgs on the GitHub release — Apple Silicon,
Intel and Intel legacy), `mas` (the Mac App Store), `ios`, `android`,
`windows` and `linux`; the Docker image always builds. Use it for a fix that
only matters somewhere, or to keep a build out of Apple and Google review.

The stores and the public release wait for every platform in the plan, the Mac
App Store included. If a build fails or never gets a machine, nothing is
published until it passes: once the run has ended, `gh run rerun <run id>
--failed` repeats that build and what depends on it.

- `release.sh` writes `skip-platforms: …` into an **annotated tag**. The `plan`
  job in `release.yml` reads it and skips those builds and store uploads; a
  manual re-run of the tag reads the same message (or override it with the
  `skip_platforms` input — `none` builds everything).
- A skipped platform's download links in README and the landing page, and its
  channel in `landing/updates.json`, stay on the version they had. Those files
  are copied into the new release and **left there**, because the links go
  through `/releases/latest/download/`.
- The store watch times each channel against the newest release whose tag
  did not skip that platform, so it does not wait on stores for a build never
  submitted.

### Add-ons built into every platform

Every release build compiles in three add-ons, each off until the writer turns
it on in Settings → Add-ons:

| Add-on | Repository | Entry |
|---|---|---|
| **Sidekick** — to-dos, ideas and cut passages beside the script | [OD-Sidekick](https://github.com/Proteus-Technologies-Private-Limited/OD-Sidekick) | `src/register.ts` |
| **Scribe** — text from photos, scans and handwriting, and transcripts of audio recordings | [OD-Scribe](https://github.com/Proteus-Technologies-Private-Limited/OD-Scribe) | `src/register.ts` |
| **TalkingBook** — a Table Read saved as an audio file or a talking-book EPUB, under File → Export → Add-ons | [OD-TalkingBook](https://github.com/softwaregames1/OD-TalkingBook) | `src/register.ts` |

That covers the three dmgs, the Mac App Store, Windows, Linux, Android, iOS,
the iOS launch check and the web app in the Docker image.

- The `plan` job pins one commit of each (its `main`, or for TalkingBook the
  reviewed commit in `TALKINGBOOK_COMMIT`, unless the manual re-run's
  `sidekick_ref` / `scribe_ref` / `talkingbook_ref` input names a branch, tag or commit)
  and writes them to the run summary. Every platform builds the same commits.
- Each build job checks them out into `build-plugins/OD-Sidekick`,
  `build-plugins/OD-Scribe` and `build-plugins/OD-TalkingBook`. TalkingBook
  has no packages of its own (its imports resolve to core's). Scribe has its own runtime packages (tesseract.js
  for OCR), so the job runs `npm ci --omit=dev --legacy-peer-deps` in its
  folder; the shared libraries are peer dependencies that resolve to core's
  copy, so the bundle keeps one React, one TipTap and one transformers.js.
- The workflow-level `OPENDRAFT_PLUGINS` points the frontend build at all
  three entries (`frontend/vite.plugins.ts`), separated by `:`. Windows splits the
  list on `;`, so its build reads `OPENDRAFT_PLUGINS_WINDOWS` instead — keep
  the two lists the same. The Docker build gets the list as a build argument;
  `Dockerfile.combined` copies `build-plugins/` into its frontend stage and
  runs `npm ci` there for each add-on with a `package-lock.json`, so the image
  never depends on packages installed outside it.
- If an entry module is missing, the build fails instead of shipping without
  the add-on.
- A manual re-run without the `_ref` inputs builds Sidekick's and Scribe's
  `main` as it is then, and TalkingBook's `TALKINGBOOK_COMMIT`. To rebuild exactly what a tag first shipped, pass the commits from
  the original run's summary.
- To ship an add-on change, merge it to that repository's `main` before
  tagging. Nothing in this repo needs to change, except for TalkingBook: its
  repository is outside this organization, so review the change and move
  `TALKINGBOOK_COMMIT` in `release.yml` to the new commit. A new built-in add-on needs a
  checkout step in each build job, a pin in `plan`, and an entry in both lists.

**Before running**, manually update the "What's New" content (step 3 below) since that requires writing the changelog for the new version. The script refuses to start without it, because the GitHub release page is written from it.

**Before running, launch the phone and tablet builds.** Look at what landed
since the last tag (`git log vLAST..main`). Anything that touches windows,
displays, native plugins or startup must be opened on the iOS simulator and
the Android emulator, from the code being released, with a script open:

```bash
cd frontend && npm run build && cd ..
APPLE_SIGNING_IDENTITY="-" frontend/node_modules/.bin/tauri ios build --target aarch64-sim --debug
./test-script/ios_sim_launch_smoke.sh      # fresh simulator; fails on a crash or Rust panic
```

2.16.0 is why. A desktop-only feature (panel windows) asked for the displays
as soon as the editor opened, on every platform. On iOS that aborts the app:
tao's `MonitorHandle` asserts the main thread and Tauri answers
`availableMonitors()` on a worker. It compiled, passed every test, went to
TestFlight and App Review, and closed on every iOS launch. It had been checked
only on macOS and in desktop browsers, and landed an hour before the tag.

Three things now stand in the way of a repeat:

- `ios-launch-check` in `release.yml` builds the tag for the simulator and runs
  the same script; `submit-stores` and `publish-release` wait for it. The
  `iOS` job in `test.yml` runs it on every push and pull request.
- Desktop-only window queries (monitors, cursor position) go through
  `frontend/src/services/desktopWindowApi.ts`, which answers without asking
  on phones and tablets; `desktopWindowApi.test.ts` fails on a direct call.
- The phone and tablet apps are not granted those commands:
  `src-tauri/capabilities/default.json` spells out `core:default` without them
  and `desktop.json` adds `core:default` back for macOS, Windows and Linux. A
  stray call is refused with an error instead of taking the app down.

Never submit to App Review or Play a build nobody has opened on that platform.

**What the script does:**
1. Updates version in all source files (tauri.conf.json, Cargo.toml, main.py, MenuBar.tsx, README, workflow, user manual)
2. Updates Cargo.lock
3. Commits and pushes to main
4. Creates and pushes the git tag (triggers GitHub Actions for all platform builds)

**Prerequisites:**
- GitHub CLI (`gh`) installed and authenticated
- Node.js in your environment (for frontend build)
- Apple signing secrets configured in GitHub (see below)
- No uncommitted changes in the working tree

**GitHub Secrets for macOS signing & notarization:**

| Secret | Description |
|--------|-------------|
| `APPLE_CERTIFICATE` | Base64-encoded `.p12` file (`base64 -i certificate.p12 \| pbcopy`) |
| `APPLE_CERTIFICATE_PASSWORD` | Password for the `.p12` file |
| `APPLE_SIGNING_IDENTITY` | `Developer ID Application: PROTEUS TECHNOLOGIES PRIVATE LIMITED (2T9Z3ANMK9)` |
| `APPLE_ID` | Apple ID email for notarization |
| `APPLE_TEAM_ID` | `2T9Z3ANMK9` |
| `APPLE_PASSWORD` | App-specific password from appleid.apple.com |

---

### Script previews in Finder and Explorer

The desktop builds carry a preview for Finder (a Quick Look extension) and one
for Explorer (a preview handler), both from `src-tauri/preview`. Tauri runs
their build scripts before it bundles the app, and they sign with the same
certificates as the app: `APPLE_SIGNING_IDENTITY` on the Mac and
`CERTIFICATE_THUMBPRINT` on Windows. No extra secret or step is needed.

A release builds the preview once on its own first
(`.github/scripts/build-system-preview.mjs`). If that fails, the release goes
on without it: a warning titled "Script preview left out" appears on the run,
and the platform config drops the preview's build step and bundle entries (the
NSIS installer skips the handler when its DLL is missing). The pull request
checks in `test.yml` still build both previews, so a break shows up there first.

The Mac App Store build leaves the extension out, because the store wants an App
ID and a provisioning profile for it. To add it: register
`com.proteus.opendraft.preview`, make a Mac App Store profile for it, embed the
profile in `Contents/PlugIns/OpenDraftPreview.appex`, and sign that with
`src-tauri/preview/macos/preview.entitlements` before signing the app without
`--deep`, which would replace the extension's entitlements with the app's. Then
drop the `rm -rf "$APP_PATH/Contents/PlugIns"` from `release.yml` and
`build-appstore.sh`.

---

## Experimental releases (betas)

A stable release is `X.Y.Z`. An experimental one is `X.Y.Z-beta.N`, a beta
leading up to a release that has not shipped yet:

```bash
./release.sh 2.18.0-beta.1
SKIP_PLATFORMS="windows linux" ./release.sh 2.18.0-beta.2   # works the same way
```

| | Stable (`v2.18.0`) | Experimental (`v2.18.0-beta.1`) |
|---|---|---|
| GitHub release | Published, marked **Latest** | Published as a **pre-release**, never Latest |
| `/releases/latest/` links (website, README) | Move to it when the PR merges | Unchanged — stay on the stable build |
| `main` | Version bump PR | Untouched: the version is set on the tagged commit only |
| iOS / Mac App Store | Uploaded; submitted for review by hand | TestFlight, handed to the public beta group automatically |
| Google Play | Production track | `beta` (open testing) track |
| Docker | `:X.Y.Z`, `:X.Y`, `:latest` | `:X.Y.Z-beta.N`, `:beta` |
| Desktop files | dmg, exe, msi, deb, rpm, AppImage | dmg, exe, rpm, AppImage — **no msi or deb** |
| In-app update notice | Everyone | Only desktops with Help → **Experimental Updates** on, or already running a beta |

### How a beta is cut

`release.sh X.Y.Z-beta.N` checks that `X.Y.Z` is newer than what `main` is on,
and that no `vX.Y.Z-beta.M` with M ≥ N exists. It branches off `main` locally,
sets the version to `X.Y.Z-beta.N` (tauri.conf.json, Cargo.toml/lock,
backend, About dialog), commits, pushes **only the annotated tag**, and deletes
the local branch. Nothing is merged, so there is no PR.

### Every beta says what is new in it

A beta has no What's New entry of its own: it is written into the `vX.Y.Z`
entry in `frontend/src/components/MenuBar.tsx` (step 3 below), the same
entry the stable release ships with. **Each beta must add to that entry**:
it needs at least one item that the previous beta's tag did not have (the
highest `vX.Y.Z-beta.M` below N). The first beta of a version needs the
entry with at least one item. An item reworded since the previous beta
counts as new. Merge the entry to `main` before cutting the beta.

`release-notes.py X.Y.Z-beta.N --check` applies the rule, and it is enforced
twice:

- `release.sh` fetches the tags and refuses to cut the beta.
- The `plan` job in `release.yml` fails a beta tag that breaks it before any
  platform builds. This catches a tag pushed by hand. The tag is public by
  then, so write the notes and tag the next beta number. A manual re-run of
  an existing tag only warns.

The release page lists this beta's items under **New in Beta N**, then the
rest under **Already in Earlier Betas of X.Y.Z**. TestFlight's What to Test
does the same. Both read the entry at the beta's own tag, so later edits on
`main` do not change what an earlier beta says it shipped.

Release tags can be pushed by anyone with write access to the repository.
`main` is protected by the "Protect main" ruleset, but tags are not.

### Version and build numbers in the stores

The stores accept only a plain `X.Y.Z` version, and every beta of 2.18.0 is
"2.18.0" to them. The difference is in the build number, which the `plan`
job works out for **every** release, stable ones included:

```
((major × 1000 + minor) × 1000 + patch) × 100 + (N for beta.N, 99 for stable)
2.18.0-beta.3 → 201800003      2.18.0 → 201800099      2.19.0-beta.1 → 201900001
```

It is the Android `versionCode` and the iOS / Mac App Store `CFBundleVersion`.
A release outranks its betas, and the next version's betas outrank it. It
replaced Tauri's default (`2017000` for 2.17.0), which leaves no room between
two releases. **Never go back to the default.** Play and App Store Connect
refuse a build number lower than one they already have, so a store build made
locally without it (for example `build-appstore.sh`) can no longer be
uploaded. The scheme tops out at major version 20 and beta 98.

The app keeps its full version: About shows `2.18.0-beta.1`, and the update
notice compares it the semver way, so a beta sorts after the release before it
and before its own release.

MSI and deb are left out of betas. WiX refuses a non-numeric prerelease, and
dpkg sorts `2.18.0-beta.1` after `2.18.0`, so apt would call the stable
release a downgrade.

### One-time setup

**TestFlight (iOS and Mac):**

1. App Store Connect → OpenDraft → TestFlight → External Testing → create a
   group named **Public Beta**. For a different name, set the repository
   variable `TESTFLIGHT_BETA_GROUP` to it.
2. Fill in Test Information (feedback email, beta description, review
   contact). Beta App Review needs it.
3. Turn on the group's **Public Link**. Anyone who opens it can join; set a
   tester limit if you want one (up to 10,000).
4. Add the link as the repository variable `TESTFLIGHT_PUBLIC_LINK`. The
   beta's GitHub release page names it.

CI does the rest with `.github/scripts/testflight-beta.sh` (fastlane `pilot`):
it uploads the build, waits for processing, sets What to Test, adds the build
to the group and submits it for Beta App Review. The first build of each new
version waits for that review, usually under a day. Later builds of the same
version are usually approved at once.

**Google Play:**

1. Play Console → Testing → **Open testing** → create the track's first
   release by hand once (countries, and "Join on Google Play" on).
2. Testers join from the store listing ("Join the beta") or from
   <https://play.google.com/apps/testing/com.proteus.opendraft>.

CI uploads each beta's AAB to the `beta` track. With managed publishing on,
press **Publish** in Play Console, as for a production release.

### Opting in on the desktop

Help → **Experimental Updates** (shown on the dmg, Windows and Linux builds,
off by default) makes the update notice offer the newest beta while it is
newer than the stable release. Someone already running a beta is offered the
next one without turning it on, and is offered the stable release once it
overtakes their beta. The store watch writes the `beta` entries into the
manifest (`.github/scripts/beta-manifest.py`). Store builds never show the
item: TestFlight and Play tell their own testers.

### Re-running

A manual re-run of `release.yml` with a beta tag behaves like the original:
the `plan` job reads the tag name. The ad-hoc `submit-stores.yml` reads the
tag from the run it is given, or from its `tag` input when that run was
itself a manual re-run. It refuses to guess, so a beta can never be sent to
App Store review or Play production by mistake.

---

## Android: the Play bundle and the GitHub APKs

`build-android` builds the app twice from one Gradle project, and the two
builds are not the same (issue #459):

| | Play bundle (`.aab`) | GitHub APKs (`_android.apk`, `_android_arm64-v8a.apk`) |
|---|---|---|
| Who gets it | Google Play | Sideloading, and F-Droid-style repositories such as IzzyOnDroid |
| Play in-app review sheet | Yes (`android-src/play/PlayReview.kt` + `com.google.android.play:review`) | No: no proprietary library at all |
| Native debug symbols | Kept, for Play Console's crash reports | Stripped (2.19.0's APK was 337 MB with them) |
| Dependency-info block | Kept (`includeInBundle`) | Off (`includeInApk = false`): it is encrypted with a Google key, and IzzyOnDroid flags it |

`OPENDRAFT_PLAY_BUILD=1` on the "Build Android AAB" step is the switch; the
"Configure Android dependencies" step appends the Gradle code that reads it,
and `test-script/android_fold_build.py` does the same for local builds (a local
build is the APK flavour unless you set the variable). Without the Play class,
`MainActivity.requestReview` answers `"unavailable"` and the app counts the
request as made, so it never retries for a sheet that cannot appear.

Two checks fail the release if this regresses:
`.github/scripts/verify-android-distribution.py apk` (no Play, Play services or
Firebase classes, no dependency-info block, stripped libraries) on both APKs,
and `… play` (PlayReview is in the bundle) on the `.aab`. Run them by hand on
any APK or bundle the same way.

The arm64-only APK exists because IzzyOnDroid caps an APK at about 30 MB,
which a four-architecture APK cannot meet. Its version code is the same as the
universal APK's; nothing installs both.

### What IzzyOnDroid reads from the repository

IzzyOnDroid takes the APK from each GitHub release and the listing from
`fastlane/metadata/android/en-US/`: `title.txt`, `short_description.txt` (80
characters at most), `full_description.txt` (simple HTML),
`images/phoneScreenshots/`, and `changelogs/<versionCode>.txt`. The changelog
for a release is the English Play note; name it after the plan job's build
number (2.19.0 is `201900099.txt`). The Play uploads pass
`--skip_upload_metadata`, so none of this text reaches the Play listing. Keep
it that way: the Play listing's title is not the same.

The APK must keep being signed with the same release keystore
(`ANDROID_KEYSTORE_BASE64`). A temporary keystore, which the workflow falls
back to when the secret is missing, would make IzzyOnDroid refuse the update.

---

## Signed in-app updates for direct Mac downloads

The Apple Silicon and modern Intel jobs can ship a native updater alongside
the DMGs. The opt-in applies to both stable and experimental releases. The
Mac App Store, legacy Intel and mobile jobs keep their usual update paths.
Windows and Linux require separate opt-ins. Local and stand-alone DMG rebuilds also default to external
downloads. Use the regular release workflow for updater-enabled builds.

1. Generate a dedicated key pair with
   `frontend/node_modules/.bin/tauri signer generate -w <path-outside-repo>`.
   Back it up securely. The Apple Developer ID certificate is separate.
2. Set the repository secrets `TAURI_SIGNING_PRIVATE_KEY` (file contents) and
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Set the repository variable
   `OPENDRAFT_UPDATER_PUBLIC_KEY` to the contents of the .pub file **last**.
   With that variable unset, no updater is compiled or advertised in the build.
   Once enabled, missing signing credentials or a key mismatch fail the release.
3. Ship a first DMG with the updater. Existing users install it manually once.
   Test the next build on both architectures before a general rollout. Keep
   using the same key. A replacement key cannot update existing installations
   without a transition release signed by the old key.

The existing notice picks the version and beta policy. Clicking **Update**
fetches `OpenDraft_VERSION_TARGET.json` from that exact release tag using
native HTTPS. Each JSON points to the matching notarized app archive and
contains its signature. CI verifies the app, signs the archive with the
version in the trusted comment, verifies the signature, and checks that both
sets of assets are attached before publishing. A release that skips macOS
needs no new updater files. Keep previously advertised tags available.

The verified download stays in memory until quit or replacement. **Remind
me later** lets someone return through Help → Check for Updates. Installation
requires a separate click in a single window with work saved. Test failed
saves, a live session, an untitled document and a second editor window. Each
should prevent relaunch. Test a corrupt archive and an offline download too.
The current app should keep running and offer a retry or a manual download.

The same client recognizes NSIS, MSI and AppImage bundles by their Tauri
bundle marker. The marker is checked again in Rust before any download.
MSI and DEB follow stable releases because the beta jobs omit them. DEB and
RPM always use the system package installer. Unknown packages open the
release page. The native feature is `desktop-updater`. Only compile it in
jobs that also publish signed updates for their platform.

![Verified download awaiting restart](screenshots/updates/ready.png)
![Restart paused to protect work](screenshots/updates/blocked.png)

## The update manifest (`landing/updates.json`)

Nothing about this file is maintained by hand, and it is split in two because
the two halves become true at different times.

**Where the app reads it from.** Not Pages, but
`raw.githubusercontent.com/.../OpenDraft/manifest/landing/updates.json` — the
`manifest` branch, which only the Store Watch workflow writes. `main` requires a
pull request, and GitHub will not accept the Actions app as a bypass actor on a
repository ruleset (`422: Actor GitHub Actions integration must be part of the
ruleset source or owner organization`), so the watch cannot commit to `main` at
all. Release assets were the other candidate and serve no
`access-control-allow-origin`, which a web view will not read.
`raw.githubusercontent` does, and the in-app user manual has fetched from that
host in released builds for some time.

So: `main` stays the human-owned source, and the `manifest` branch is the
composed, machine-owned copy the app actually reads. The branch is overwritten
each run, not appended to — it is derived, not authored.

**Download channels** (`dmg`, `win`, `linux`, `apk`) are bumped on `main` by
`release.sh`, which calls `test-script/update_download_manifest.py`. These are
downloadable the instant CI publishes the release. Store Watch copies them onto
the `manifest` branch on its next run after the release PR merges.

**Store channels** (`ios`, `mas`, `play`) are left alone at release time,
because Apple and Google are still reviewing. Naming the new version there would
send people to a listing still offering the build they already have. They are
moved later by the **Store Watch** workflow, which asks each store what it is
actually serving:

- Apple — the iTunes lookup API, no credentials. Asked **twice**, once per
  storefront: the iOS and Mac App Store entries share an app id and a product
  page, but they are separate records (`software` and `mac-software`, the latter
  needing `entity=macSoftware`) at separate versions, because review approves
  the two builds separately. v2.1.0 was the proof — the single default record is
  the iOS one, and writing it to both channels pinned `mas` to 2.0.0 while the
  Mac App Store was already serving 2.1.0, so Mac App Store users on 2.0.0 were
  told they were up to date. Whichever record is missing from a reply is
  reported as unknown; the other platform's version is never a substitute.
- A store channel never moves backwards. Every run recomposes the manifest from
  `main`, whose store entries are stale by design, so the versions the last run
  published (read off the `manifest` branch and passed in as `--previous`) are
  floors. Without that, one lookup that could not answer would republish
  `main`'s old version and take the notice away from that store until a later
  run happened to succeed. To correct a store channel downwards, delete the
  `manifest` branch.
- Google — the Play Developer API, using the same
  `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_BASE64` secret `submit-stores.yml` uses. The
  track release's name is preferred; the versionCode is the fallback, decoded
  with Tauri's `major*1000000 + minor*1000 + patch`.

### Why the watch turns itself off

Neither store sends a webhook, so something has to ask more than once, and the
schedule is the only delay Actions offers. What it must not do is ask forever:

1. `publish-release` **enables** Store Watch and dispatches it. Enabling is a
   separate step because a disabled workflow ignores every trigger, including
   that one.
2. While enabled it wakes every 30 minutes.
3. Once the manifest is *finished* it runs `gh workflow disable` on itself. A
   disabled workflow's schedule does not fire, so between releases it runs
   *zero* times.
4. If a submission is rejected the stores never catch up, so it also gives up
   after 14 days, opens an issue naming the channel, and disables itself.

"Finished" means both halves, not just the stores. The target comes from the
published release tag rather than from the manifest, and the download channels
must equal it too — otherwise the watch could switch off while the branch still
advertised the *previous* version's downloads, because `release.sh`'s bump only
reaches `main` when the release PR merges, which is after the release is
published.

**It ships disabled.** A new workflow with a `cron` starts firing as soon as it
lands on main, so it was switched off once by hand after merging. If you ever
need it back before a release, run it from the Actions tab — dispatching also
re-enables it.

---

## Manual release (step-by-step)

Use this if the script fails partway or you need more control.

### 1. Decide the new version

Choose the next version number following semver (e.g. `0.3.0` → `0.4.0`).

Throughout this guide, replace `X.Y.Z` with the new version.

**One number, every platform.** `src-tauri/tauri.conf.json` is the only place a
version is decided. Every store and download derives from it: Tauri writes it
into `CFBundleShortVersionString` for the App Store builds and into the Android
`versionName`, and `release.sh` seds it through the rest of the tree.

Never set a version by hand in App Store Connect, and never pass
`--app_version` to `submit-stores.yml` with anything but the number already in
`tauri.conf.json`. Doing that in the past left the App Store on 1.8 while every
other platform was on 0.26.3 — the same app, two numbers, so the version in
Help → About matched nothing a user could look up, bug reports were ambiguous,
and the in-app update check of issue #106 had nothing it could compare against.
Release 2.0.0 exists to put the two back together.

Two constraints on the number you pick:

- **Apple only goes up.** Each App Store version must sort strictly greater than
  the last published one, so after 2.0.0 there is no going back to `0.x`. This is
  why unification had to clear 1.8 rather than pull Apple down.
- **Android's `versionCode` only goes up too.** Tauri derives it as
  `major*1000000 + minor*1000 + patch`, so 0.26.3 was 26003 and 2.0.0 is
  2000000. Fine going forward, but it means minor and patch must stay under
  1000 and the major can never be lowered.

### 2. Update version in all source files

| # | File | What to change |
|---|------|----------------|
| 1 | `src-tauri/tauri.conf.json` | `"version": "X.Y.Z"` |
| 2 | `src-tauri/Cargo.toml` | `version = "X.Y.Z"` |
| 3 | `backend/app/main.py` | Three occurrences of `version="X.Y.Z"` (FastAPI app + two health endpoints) |
| 4 | `frontend/src/components/MenuBar.tsx` | `Version X.Y.Z` in the About dialog |
| 5 | `README.md` | Download link filenames (`.dmg`, `.exe`, `.msi`, `.deb`, `.AppImage`, `.rpm`) |

After updating Cargo.toml, run `cargo generate-lockfile` in `src-tauri/` to sync `Cargo.lock`.

### 3. Update "What's New" content

Write the feature list / changelog for this version in:

The manual here is `user-manual-3/` for a 3.x release and `user-manual/` for a 2.x one.

| # | File | Section |
|---|------|---------|
| 1 | `frontend/src/components/MenuBar.tsx` | The "What's New in vX.Y.Z" list inside the About dialog (~line 571) |
| 2 | `user-manual/index.html` | The `<h2 id="whats-new">What's New in vX.Y.Z</h2>` section |
| 3 | `user-manual/search.js` | Update the search index entry for "What's New" |

**Never name Android where the iOS or Mac app will show it.** App Review
rejects an Apple build that mentions another mobile platform anywhere a user
can see it (guideline 2.3.10) — and it reads Help → About and the user manual,
not just the store's release notes. Write "phones and tablets" where that is
true, and wrap anything that has to say Android:

- `MenuBar.tsx`: `<NotOnApple>…</NotOnApple>`, or
  `<NotOnApple apple="iPhone and iPad">iPhone, iPad and Android</NotOnApple>`
  when the sentence needs different words on Apple
- `user-manual/*.html`: `data-platform="android"` on the element (a `<span>`
  for a few words, an `<li>`, or a whole section), worded so the sentence still
  reads correctly without it
- the reverse for the Android app: `data-platform="apple"` on manual text that
  names iPhone, iPad or iOS, and `<NotOnApple apple="…iPhone…">` in
  `MenuBar.tsx` so the Android app shows the neutral wording

A What's New item about something only the desktop downloads have (the
Finder and Explorer previews, say) goes in
`<DesktopDownloadsOnly><li>…</li></DesktopDownloadsOnly>`: the Mac App Store
and mobile apps, and TestFlight's notes, leave it out.

`src/services/appleReviewText.test.ts` fails, quoting the text, if a release
note or manual page names Android outside those. Run
`test-script/generate_manual_manifest.py` after editing the manual so
installed copies pick the change up.

### 4. Update user manual footer version

All HTML pages in `user-manual/` have a footer with the version:

```html
OpenDraft User Manual · vX.Y.Z · Made by Proteus Technologies
```

Update the version in the footer of every `.html` file in `user-manual/`.

### 5. Commit version bump

`main` only takes changes through a pull request (the "Protect main" ruleset
blocks direct pushes, admins included), so the bump goes on a branch:

```bash
git switch -c release/vX.Y.Z
git add -A
git commit -m "Bump version to X.Y.Z"
git push -u origin release/vX.Y.Z
gh pr create --base main --title "Release vX.Y.Z" --body "Version bump for vX.Y.Z"
# merge the PR, then: git switch main && git pull
```

### 6. Create the GitHub release

Tag and push:

```bash
git tag vX.Y.Z
git push origin vX.Y.Z
```

This triggers the GitHub Actions workflow (`.github/workflows/release.yml`) which builds all platforms:
- **macOS** (.dmg) — signed and notarized with Apple Developer certificate
- **Windows** (.exe, .msi) — optionally signed
- **Linux** (.deb, .AppImage) — built without debug info, which would more than double the installed app; its crash traces have function names but no line numbers
- **Android** (.apk, .aab)

Wait for the workflow to complete successfully. Verify all platform assets are present on the release.

The release page's description is written by the `publish-release` job just
before it publishes: this version's What's New from `MenuBar.tsx` (converted
by `.github/scripts/release-notes.py`), then a download table of the files
actually on the release. Nothing has to be pasted into GitHub. To correct a
published page, fix the What's New on `main` and run the **Rewrite release
notes** workflow (`release-notes.yml`) with the tag. To preview a page locally:

```bash
python3 .github/scripts/release-notes.py X.Y.Z --notes-only
```

### 7. Post-release verification

- [ ] Download link from README works for each platform
- [ ] User manual "Download" header link goes to the release page
- [ ] User manual installation page links to the latest release
- [ ] About dialog in the app shows the new version and correct "What's New"
- [ ] The GitHub release page shows the same What's New and a download row per platform
- [ ] open-draft.com updated (next section)

### 8. Update the server (open-draft.com)

The release pushes the combined backend + collab image to GHCR as
`opendraft-combined:X.Y.Z` and `latest`, but nothing installs it on the VM.
Desktop and mobile apps talk to that server, so server-side fixes (sign-in,
email links, collaboration) reach nobody until this is done. Once the
`build-docker` job is green, on the VM:

```bash
cd <repo checkout>/deploy && git pull && ./deploy.sh --combined
```

`OPENDRAFT_VERSION` stays unset in the VM's `deploy/.env`, so this pulls
`latest`. `git pull` also brings any change to `docker-compose.combined.yml`
(new environment variables, for instance), so `.env` only needs editing for
secrets or host names.

Then check:

- [ ] `https://open-draft.com` loads and you can sign in
- [ ] `https://collab.open-draft.com/health` answers within a second
- [ ] A password reset email links to `https://open-draft.com/reset-password`

**Rolling back:** set `OPENDRAFT_VERSION=<previous version>` in `deploy/.env`
and run `./deploy.sh --combined` again. Remove the pin once a fixed release is
out.

---

## Quick reference: files to touch per release

```
src-tauri/tauri.conf.json          # version
src-tauri/Cargo.toml               # version
backend/app/main.py                # version (3 places)
frontend/src/components/MenuBar.tsx # version + What's New
user-manual/index.html             # What's New + footer
user-manual/search.js              # search index
user-manual/*.html                 # footer version (all pages)
README.md                          # download link filenames
```
