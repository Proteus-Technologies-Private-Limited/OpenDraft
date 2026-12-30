# Screenplay dictation

Enable **Dictation** in **Settings → Add-ons** first. Read “What leaves your device” and choose an available engine, language and optional voice commands before pressing **Turn On**. These choices persist locally and can be deleted when disabling the add-on. While off, dictation has no menu or panel and performs no capture or downloads.

Open **Tools → Dictation…** (after Table Read) from an editable script. Speak one short phrase,
stop, review or correct the transcript, and choose **Insert into script**. The
script is never changed by an interim result or a cancelled recording. Dictation stays in a non-modal sidebar panel: click elsewhere in the screenplay while it is open to choose where the reviewed transcript goes.

## Push-to-talk

Off until the writer chooses a shortcut in the add-on's settings, because holding
it turns the microphone on. With the cursor in the script, hold it, speak, and let
go. The panel does not need to be open. A label at the
bottom of the window shows that the microphone is on, then that the phrase is
being recognised. The words go in where the cursor was when the key went down,
even if the writer has moved or typed since, as one undo step and **without the
review step** the panel has. English voice commands work if they are turned on.

- Escape while holding the key drops the phrase. A press under 0.3 seconds is
  treated as a slip and inserts nothing.
- One phrase at a time: a press while the last phrase is still being recognised
  says so and records nothing.
- Losing the keyboard (another window or tab) ends the phrase as letting go does.
- Local Whisper still stops at 30 seconds; the browser and device engines stop
  at 60. Unlike the panel, the browser engine keeps listening through pauses.
- A message lists the words left out as fillers or changed to match a name in the script. Undo takes
  the whole phrase out.
- The shortcut is stored with the other dictation preferences. If a command, fixed shortcut, macro or the element
  menu has the same keys, that one runs and push-to-talk does not; the settings
  say so.
- Not offered in the native Android app, where the system speech dialog takes the
  keyboard and the key's release never reaches OpenDraft.

## Hands-free

**Start hands-free** in the Dictation panel keeps the microphone on until the
writer stops it. It hears when speech starts and, after a pause, writes the
phrase where the cursor was when the phrase began, as one undo step and **without
the review step**. Selected text is kept, and the phrase goes in after it. The panel closes; a label at the bottom of the window shows
that the microphone is on, with a Stop button.

- **Local Whisper only.** The microphone is on between phrases too, so nothing it
  hears may leave the device. With another engine the panel says so. It is
  therefore not available in the native Android or Linux apps.
- **Hearing speech** is done by Silero VAD (MIT), which scores every 32 ms of audio
  in its own worker. The first use downloads it from huggingface.co (2,243,022 bytes,
  `onnx-community/silero-vad` at revision `e71cae966052b992a7eca6b17738916ce0eca4ec`).
  Audio is held in memory only, and only speech reaches Whisper.
- **The pause that ends a phrase** is 0.6, 1.2 (default) or 2.5 seconds, chosen in the
  add-on's settings. Less than a quarter of a second of speech is dropped as a cough or
  a click. A phrase over 20 seconds ends at the next small gap, and at 28 seconds in any case.
- Phrases said while an earlier one is being recognised wait their turn and are
  written in order. Names from the script, left-out filler sounds and English voice commands
  work as in push-to-talk. With commands on, “stop listening” or “stop dictation” turns it off.
- **Stop** turns the microphone off at once and still writes what was said before it.
  Hiding the app does the same, as do 5 minutes without speech. Opening another script,
  replacing this one or turning the add-on off drops what is not written yet. Saving an
  untitled script for the first time changes nothing.
- **Paused in another window or a dialog.** What is said there, such as a phone call or a
  note for a dialog, is not heard. The phrase under way is finished, and listening goes on
  when the writer is back in the script. The microphone itself stays open meanwhile, and
  its audio is thrown away.
- A phrase the engine fails on is reported and skipped. A second failure in a row ends the session.
- Speech that starts while Table Read is playing, or in Run Lines, is ignored.
- The panel and push-to-talk cannot record while hands-free is on.

The code is `handsFree.ts`, `services/listen.ts`, `services/speechWorker.ts` and
`utils/phrases.ts` in `frontend/src/addons/dictation/`.

## Recognition choices

- **Local Whisper** (default wherever supported): records up to 30 seconds, releases
  the microphone, and runs a multilingual Whisper model in a WebAssembly worker.
  The writer chooses one of three (see [Speech models](#speech-models)).
  The first recognition with a model downloads its assets from **huggingface.co**, exposing
  your IP address.
  Tokenizer/configuration and bundled ONNX runtime assets are additional.
  The browser can cache model assets; cache eviction or unavailable caching causes re-downloads. Audio is not uploaded. Model loading and
  inference may take several minutes on slower devices. This is phrase-based,
  not continuous dictation. A microphone-capable secure context is required:
  HTTPS, localhost or a supported desktop web view.
- **Browser speech service**: uses SpeechRecognition/webkitSpeechRecognition in the web app only. It is not offered inside Tauri desktop or mobile webviews, even when a constructor exists.
  Availability depends on the browser and installed service; a browser can send
  recorded voice to Google, Apple or Microsoft. This requires choosing the engine before activation, followed by a separate Start click.
- **Device speech service** (the only engine offered on native Android): iOS uses SFSpeechRecognizer
  with microphone and speech permission prompts, requiring on-device recognition when supported for the selected language. iOS resolves the saved language against Apple's supported locales, preferring the current region when its language matches and otherwise a supported default region. Android opens the system
  recognition dialog, whose provider owns the microphone and permission UI.
  Otherwise Apple may process recorded voice remotely. Android requests offline recognition, but its provider (usually Google) can ignore that preference and process audio remotely.
  Android's system dialog is intentionally allowed to cover the app while it
  listens. Cancel that dialog to return without inserting anything.

No API key or external speech server is required. No model is downloaded on
app launch. Cancel/Close discards pending callbacks and stops recording; local
inference workers are terminated. Successful phrases reuse the worker and loaded model until the dialog closes. Stop on iOS ends audio and waits up to 10 seconds for a final result; Cancel discards results immediately. The prior iOS audio-session category, mode and options are restored for Table Read. Native events are scoped to session ids so
late callbacks and another window's events cannot insert text into this script.
Switching scripts cancels the old dialog's session. Read-only views cannot insert.
Microphone denial, unsupported engines, unavailable providers and download or
inference failures are shown in the dialog instead of silently switching engines.

Native Linux WebKitGTK capture is unsupported in this build; use a microphone-capable browser for Local Whisper. Unsupported engines are omitted rather than silently falling back to a remote provider.

## Speech models

**Speech model**, in the add-on's settings, sets which Whisper the local engine runs, for the panel, push-to-talk, hands-free, **Speak** and **Write It Out** alike. All three know every dictation language and take the script's names as a hint. OpenAI publishes their weights under Apache 2.0.

| Setting | Model and pinned revision | q8 weights |
|---|---|---|
| Smallest | `onnx-community/whisper-tiny` at `ff4177021cc41f7db950912b73ea4fdf7d01d8e7` | 40,844,231 bytes (39 MiB) |
| Balanced (default) | `onnx-community/whisper-base` at `27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c` | 76,894,629 bytes (73 MiB) |
| Most accurate | `onnx-community/whisper-small` at `36050c46d777d46dc4b5f43f6d90574fc38f8732` | 249,077,005 bytes (238 MiB) |

Preferences saved before there was a choice stay on Smallest, the model already downloaded, so nobody is caught offline by a new download.

Wrong words per 100, on 20 recordings of real speakers per language (the first in the FLEURS test set), without names; characters instead of words for Japanese:

| | en | fr | de | es | it | pt | pl | ja |
|---|---|---|---|---|---|---|---|---|
| Smallest | 35 | 213 | 50 | 91 | 70 | 118 | 424 | 160 |
| Balanced | 10 | 33 | 22 | 8 | 21 | 18 | 44 | 28 |
| Most accurate | 7 | 19 | 12 | 5 | 12 | 7 | 22 | 12 |

A figure above 100 means that more words were written than said: the smallest model can get stuck repeating a word. The sample is small, so read the table as a ranking, not as exact rates.

In Chromium on a 2.1 GHz server processor, a phrase of 6 to 9 seconds took about 2 to 3 seconds with Smallest, 4 to 5 with Balanced and 15 to 18 with Most accurate, whose page peaked at about 1.5 GB of memory (0.9 GB with Balanced). A phone or tablet may close a page that large, so Most accurate is not offered there.

Changing the model starts a new worker, which frees the old model's memory. The old download stays in the browser's cache until the browser clears it. A download has no time limit as long as it moves; recognition stops with a message after three minutes without progress.

The models are listed in `frontend/src/addons/dictation/services/models.ts`.

## Names from the script

Speech recognisers misspell names they have not met. When a recording starts, dictation reads the characters and places of the open script (cues, scene headings, and character and location profiles) and uses them in two ways:

- **As a hint while recognising.** Local Whisper gets the names as earlier context, most used first, up to 160 tokens; if it answers with a name, Whisper's own no-speech score is checked first, so a silent or noisy clip does not produce one. Apple's recogniser gets up to 100 of them as contextual strings, only when it runs on the device. The names are never given to a browser speech service, to Android's speech dialog, or to Apple's servers.
- **As a correction afterwards**, on this device and for every engine. An ordinary word is never swallowed into a name (*Dan at* is not DANA). A word is changed only if it could be a misheard name: a word the dictionary does not know, or one capitalised inside a sentence. Real words and real names change only when they sound the same (*Mark* → *Marc*), so WILL never takes the verb "will". The panel lists each change, and **Use what was heard** puts the transcript back.

A name spelled unlike it sounds needs its **Pronunciation** filled in on the character or location profile: with *shiv-AWN* for SIOBHAN, "Shivon" becomes "Siobhan". Without a loaded dictionary for the dictation language, only words capitalised inside a sentence are considered.

The code is `utils/names.ts` (collecting and correcting), `names.ts` (the open script) and `services/whisperPrompt.ts`, all in `frontend/src/addons/dictation/`.

## Leaving out fillers

**Leave out filler sounds** is **off by default**, because a character may be meant to hesitate. When it is on, every engine's final transcript loses sounds such as *um*, *uh* and *erm*, with the pause commas around them, before names are matched. The panel lists what went, and **Use what was heard** puts it back; push-to-talk shows the same list as a message.

- Each language has its own short list of sounds that are not words in it (English, French, German, Spanish, Italian, Portuguese, Polish and Japanese). *Um* goes in English but stays in German and Portuguese, where it is a word.
- Real words are never removed: *like*, *you know*, *hmm*, *ah* and repeated words stay. So do *uh-huh*, *uh-oh*, *the ER*, *get 'er done*, a questioning *Um?*, a quoted "um", and a name in the script such as MR. UM.
- A phrase that is only a filler is kept, and with voice commands on, `literal` keeps the phrase as spoken.
- Of the commas around a filler, one stays (*No, um, I won't* → *No, I won't*), unless the word before runs straight on into the next: *the, uh, door* → *the door*. Each language has a short list of such words; Japanese always keeps one.

Many recognisers, Whisper among them, already drop some of these sounds themselves. The code is `utils/fillers.ts` and `transcript.ts` in `frontend/src/addons/dictation/`.

## English voice commands

Commands are **off by default**. Enable **Interpret English voice commands** in the add-on settings,
then review the recognized command before inserting it:

| Whole phrase | Result |
|---|---|
| `new scene` | Start an empty scene heading |
| `character Sarah` | Start a character cue containing `SARAH` |
| `action`, `dialogue`, `parenthetical`, `transition` | Start that element |
| `new paragraph` or `new line` | Start an action paragraph, or dialogue inside a dual-dialogue column |
| `literal new scene` | Insert the words `new scene` |

Commands match a complete phrase, case-insensitively, with terminal punctuation
ignored. They never match a substring such as “We need a new scene.” Commands
append after a populated paragraph rather than converting its existing words.
Ordinary text replaces the selected text, with surrounding spaces adjusted.
Insertion uses a normal ProseMirror transaction so existing suggestion, revision,
undo and collaboration processing applies. Title pages, AV cells and selections
across paragraphs are rejected with an explanation. Inside dual dialogue, character, dialogue, parenthetical and new-paragraph commands stay in the current speaker's column. Scene headings, action and transitions are rejected there rather than breaking the two-column structure.

## Reference repositories

The implementation is independent code. The attached OpenSuperWhisper and Parrot
repositories informed bounded recording and the separation of recognition from
transcript processing; Voquill and Whisper_dictation informed keeping local
recognition separate from provider-backed recognition. No third-party application
code or model weights were copied into OpenDraft. The existing Transformers.js
and ONNX dependencies provide the local runtime; it uses the same bundled WASM
asset configuration as Table Read's Kokoro worker.

## Verification

Tests cover leaving out fillers and the words that must stay, matching misheard names and leaving ordinary words alone, command matching, literal text, selection preservation, a single undo
step, unsupported elements, final/interim separation, cancellation during a
permission prompt, microphone cleanup, late native callbacks and session isolation.
Tests also cover settings persistence/forgetting, platform engine availability,
worker reuse, cancellation during inference and polling after Stop for a final result.
A Chromium UI check with controlled recognition events covers activation privacy,
no model fetch before starting, remembered settings, command insertion, modal
focus/Escape, script-switch cancellation, disabling/forgetting and a 375px-wide viewport. This is not an acoustic accuracy test.

Hands-free was run in Chromium against a production build, under the desktop app's
content security policy, with a recording as the microphone: synthesised speech with
typing and rain between the phrases.

Before release, test on real supported devices:

- Hands-free: a real microphone in Safari, Firefox and the macOS, Windows and iOS apps.
- Web and desktop: microphone allow/deny, actual Whisper model download/cache and
  inference, offline reuse, language choice and cancelling during download.
- macOS: signed app and Mac App Store sandbox microphone permissions.
- Names: dictate an unusual character name with Local Whisper and with iOS on-device recognition.
- iOS: build with Speech/AVFoundation frameworks and the microphone/speech usage
  descriptions, then test allow/deny, Stop, backgrounding, interruptions and iPad
  multi-window. Re-test in a signed device build.
- Android: compile and test a minified release with the JNI keep rules; test a
  speech provider present/absent, system-dialog cancellation and a second window.

The tracked iOS project compiled successfully in an unsigned Simulator build in
[CI run 41510996738](https://github.com/Proteus-Technologies-Private-Limited/OpenDraft/actions/runs/41510996738)
for commit `92db4fc154d7adcc7312b7734bc80c2c4c2a2cd8`, without project regeneration.
The frontend and Android Rust checks also passed. This establishes compilation;
it does not establish microphone, Kotlin packaging or signed-device behavior.

See [Native validation](dictation-native-validation.md) for the confirmed evidence,
signature/notarization checks and physical-device test procedure. Signed macOS
microphone testing and physical iOS Stop/Table Read checks remain **not run**.
