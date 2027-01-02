# Building an OpenDraft Plugin

This is the document to give a coding agent (or a developer) who is building an
OpenDraft plugin in **another repository**, including a host app that wraps
OpenDraft. It explains the contract, where each extension shows up, how a host wires
plugins in, and the rules a plugin has to follow.

The types themselves are not copied here. The source files linked below are the
contract; read them, not a summary of them.

---

## Brief to hand a coding agent

> You are building a plugin for OpenDraft, an open-source screenwriting app
> (React + TipTap frontend, FastAPI backend, Tauri desktop/mobile shells).
> OpenDraft is reachable from this repo as `core/` (a git submodule, or a link
> to a sibling checkout as OD-Sidekick does).
>
> 1. Read `core/docs/PLUGIN_DEVELOPMENT.md` in full before writing code.
> 2. The contract is `core/frontend/src/plugins/registry.ts` (frontend) and
>    `core/backend/app/plugins.py` (backend). Import types from
>    `@core/plugins/registry`.
> 3. Do not edit anything under `core/`. If an extension point you need is
>    missing, stop and describe the hook that would be needed; it gets added to
>    OpenDraft as a general-purpose extension point.
> 4. The desktop and mobile apps have **no Python backend**. Anything that must
>    work there has to run in the frontend. A frontend plugin ships two ways
>    (section 3): as a **runtime plugin** — a folder dropped into a web
>    server's `backend/plugins/`, no rebuild of core — and, for the desktop
>    and mobile apps, compiled in with `OPENDRAFT_PLUGINS=<entry file>` on
>    core's own build.
> 5. Keep data in the script with `pluginRegistry.setDocumentData`, never as a
>    custom node or mark (a script holding one opens blank without the plugin).
> 6. If the plugin sends any of the writer's text off the device, it must be an
>    opt-in add-on (`optIn: true`) with a `privacy` statement.
> 7. Follow section 6 for anything that touches the script or a panel:
>    capturing and inserting text, scrolling to it, drag and drop, layout on
>    phones, and touch screens. Each item there is a mistake already made once.
>
> The plugin I want: <describe the feature, the menu/panel/export/report it
> needs, and which platforms it must run on>.

---

## 1. The contract

### Frontend — `frontend/src/plugins/registry.ts`

A plugin is one `OpenDraftPlugin` object passed to `pluginRegistry.register()`.
Every field except `id`, `name` and `version` is optional.

| Field | What it adds | Key type |
|---|---|---|
| `menuItems` | Items (and submenus) in File, Edit, Format, View, Story, Production, Help. `Tools`, the name from before 3.0, still works: its items go to the end of Story | `PluginMenuEntry`, `PluginMenuChildEntry` |
| `panels` | A component in a UI slot (see section 2) | `PluginPanelEntry` |
| `routes` | A new page, or a replacement for a built-in page (`override: true`) | `PluginRouteEntry` |
| `editorExtensions` | TipTap extensions added to the screenplay editor | TipTap `Extension` / `Node` / `Mark` |
| `importers` | A file format in every import path; a built-in format always wins | `PluginImporter` → `PluginImportResult` |
| `exporters` | A format under File → Export → Add-ons | `PluginExporter` |
| `reports` | A table in Production → Reports, with CSV/PDF export | `PluginReport` → `ReportTable` |
| `sceneActions` | Buttons in Scene Details, per scene or per shot, with an optional preview | `PluginSceneAction`, `PluginSceneBrief` |
| `grammarProviders` | Extra writing suggestions next to the built-in rules | `GrammarProvider` → `GrammarIssue[]` |
| `init`, `destroy` | Start-up work once a script is open; `destroy` undoes it (plugin removed or replaced, add-on turned off) | `PluginContext` |
| `optIn`, `defaultEnabled`, `privacy`, `settings`, `onActivate`, `onDeactivate` | Makes the plugin an add-on the writer turns on in Settings → Add-ons. `defaultEnabled` is its own default, applied only under the rule in section 5; a saved choice takes priority | `PluginSettingsProps`, `PluginDeactivateContext` |
| `nameKey`, `descriptionKey`, `labelKey`… | Translated text (see section 5) | — |

Other registry calls:

- `pluginRegistry.registerGrammarProvider(name, fn)` — the same as
  `grammarProviders`, but registered on its own.
- `pluginRegistry.registerUpgradeHandler(fn)` — opens a host's upgrade/checkout
  flow from the "quota exceeded" dialog (`components/QuotaExceededDialog.tsx`).
  Core hides the Upgrade button when no handler is registered.
- `pluginRegistry.subscribe(fn)` — runs `fn` when plugins come, go or are
  turned on/off.
- `pluginRegistry.getEditor()` — the editor open right now, or null.
- `pluginRegistry.getDocumentData(id)` / `setDocumentData(id, value)` /
  `subscribeDocumentData(fn)` — the plugin's own JSON kept **inside the open
  script** (see below).

**Host services** (`@core/plugins/host`, `frontend/src/plugins/host.ts`) — what
core does for a plugin that it could not do the same way on every platform:

- `pickFile(filters?)` → `{ name, bytes: ArrayBuffer } | null` — ask the writer
  for one file the way File → Import does: the native dialog on desktop (bytes
  read as a raw IPC response, so a large audio file or scan is not turned into
  a JSON array), the native document picker on Android (read the same raw
  way), a file input on iOS and the web. `null` means the writer cancelled,
  closing the picker included, so a spinner can always stop; a failed read
  rejects with the reason. Extensions may be written `png`, `.png` or `*.PNG`.
  Phone and tablet pickers ignore filters, so check the extension of what
  comes back. Use this instead of your own `<input type="file">`, which is
  unreliable in the Android web view.
- `insertFountain(text, editor?)` → `boolean` — parse Fountain and insert it at
  the cursor of the open script (or the editor given), exactly as
  Edit → Paste as Fountain does: one ordinary transaction, so undo, revision
  marks, suggestions and collaboration treat it as typing. A single plain line
  goes in at the caret; prefix a paragraph with `!` to force Action. Returns
  `false`, changing nothing, when no script is open, it is read-only, there is
  nothing to insert, or the editor will not take it where the selection is.
- `recordTableRead({ split, sink, signal, onProgress?, onSkip?, editor? })` →
  `{ sampleRate, parts, language, direction, skipped }` — record the script as Table
  Read reads it: the same lines, cast voices, delivery notes and pauses.
  `split: 'scenes'` starts a new part at each scene, `'read'` keeps one.
  Samples arrive at the `sink` a line at a time, mono floats at `sampleRate`
  (`startPart(sceneIndex, sampleRate)`, `samples(chunk, signal)`, `endPart()`), so encode
  as they come rather than keeping them. Each part gives its scene heading
  (`title`), `duration` and lines (`kind`, `text`, `cue`, `begin`, `end` in
  seconds); `language` is a BCP 47 tag or `null`. Only AI voices can record:
  with the platform's own voices it rejects with an error named
  `CannotRecordError` before anything is read, and with nothing to read with
  `NothingToRecordError`. A line the voice will not read as written is left
  out: `onSkip(text)` is called, `skipped` counts them, and the recording goes
  on (core's export dialog tells the writer); three such lines in a row end
  it with an error named `LineNotReadError`, as they stop playback. Playback's speed and volume are
  not in the recording. Each line is a request to the writer's voice engine,
  which may be a paid cloud provider, so call it from an exporter marked
  `usesTableRead` (below), which tells the writer first.

`@core/plugins/host` was added after the first runtime-plugin release, still
under API version 1. A runtime plugin that may load on an older core should
check `window.__OPENDRAFT_PLUGIN_HOST__.modules.includes('@core/plugins/host')`
before relying on it: without that check, its import is undefined there and
the plugin fails to load (logged and skipped).

**Keeping data in the script.** Each plugin can keep one JSON value in the open
script, under its own id. `setDocumentData` stores a JSON copy (it throws, with
a message fit to show, for a value that is not JSON or is over 2 MB) and marks
the script for saving, like a note edit; `undefined` removes the entry. Core
then carries it everywhere the script goes:

| Where | How |
|---|---|
| Save / reopen (web, desktop, mobile) | `_pluginData` in the saved payload (`utils/saveContent.ts`), restored on every load path |
| .odraft, backups, project zips | part of the payload |
| FDX | an `<OpenDraftPluginData>` element after `<Content>`; Final Draft ignores it, OpenDraft reads it back |
| Fountain | a `/* OpenDraft plugin data … */` boneyard block at the end; never printed |
| Linked files (.fdx / .fountain saved in place) | the same as FDX / Fountain |
| Collaboration | synced per plugin: each plugin's entry is its own value, so two plugins never overwrite each other; only two edits to the same plugin's entry race, and the last writer wins |
| PDF, DOCX, Fade In / OSF | not carried: these are print or other-app formats |

An entry is kept even while its plugin is off or not installed, so opening a
script without the plugin never loses its data. Subscribe to hear about any
change — your own writes, another script opened, an import, a collaborator.
Store data, not schema: a script holding a plugin's **node or mark** opens blank
where that plugin is missing, which is why document data exists. The code is
`stores/pluginDataStore.ts` and `utils/pluginData.ts`.

**When `init` runs.** Once per plugin: the first time a script's editor is
ready while the plugin is active. For an add-on that means once the writer has
turned it on; a plugin registered (or an add-on turned on) while a script is
already open starts straight away. Opening another script does not run it
again. `ctx.editor` always reads the editor open *now* (null between scripts),
so keep `ctx` and read `ctx.editor` when you need it — don't keep the editor
itself. A throw is logged and the other plugins still start. History views are
read-only and do not count as an open editor.

**The add-on lifecycle.** For an add-on, in order:

1. **Turned on** (by the writer, or at start-up when it was left on):
   `onActivate` runs. `init` waits for it — it runs only once `onActivate` has
   *succeeded* (and a script is open). If `onActivate` throws or rejects, the
   add-on is left off: none of its menus, panels or other contributions show,
   and `init` does not run. Turned on from Settings → Add-ons, the writer sees
   the error; at start-up it is logged, and the writer's choice is kept so the
   next start tries again.
2. **Turned off**: its contributions are withdrawn at once; then `destroy` runs
   if its `init` had run (so listeners, timers or editor hooks set up in `init`
   stop), then `onDeactivate`. A throw from `destroy` is logged.
3. **Turned on again**: `onActivate`, then `init` again — so whatever `init`
   sets up, `destroy` must tear down.

`destroy` also runs when a plugin is unregistered, and when a plugin is
registered under an id already in use: the old plugin's `destroy` runs before
the new one takes its place (and the new one gets its own `init`). Each call is
wrapped in `try/catch`.

### Backend — `backend/app/plugins.py`

- `register_router(name, router, prefix=None, tags=None)` mounts a FastAPI
  `APIRouter` at `/api/ext/{name}`. Call it **before** `from app.main import app`:
  core includes the routers while `app.main` is imported, ahead of its SPA
  catch-all route.
- `register_hook(event, callback)` — sync or async callbacks, called with
  keyword arguments. The events core actually fires:

| Event | Arguments | Where it fires |
|---|---|---|
| `project:created` | `project` | `api/projects.py` |
| `project:deleted` | `project_id` | `api/projects.py` |
| `script:before_save` | `project_id`, `script_id`, `content` | `api/projects.py` |
| `script:after_save` | `project_id`, `script_id`, `content` | `api/projects.py` |
| `quota:check:create_script` (gate) | `user` | `api/projects.py`, `api/scripts.py` (`services/quota_service.py`) |
| `quota:check:upload_asset` (gate) | `user`, `size` | `api/assets.py` (`services/quota_service.py`) |
| `quota:check:create_reader_copy` (gate) | `user`, `script_id`, `project_id`, `mode` | `api/reader_copies.py` (`services/quota_service.py`), when a copy is made and when an expired one is brought back |
| `reader_copy:created` | `user`, `token`, `script_id`, `project_id`, `mode` | `api/reader_copies.py`, after a copy is made |
| `reader_copy:check:open` (gate) | `token`, `request`, `action` (`"read"` or `"feedback"`) | `api/reader_copies.py`, on both public routes once core has found the copy shared and not expired |
| `reader_copy:opened` | `token`, `request` | `api/reader_copies.py`, after a copy is read |
| `reader_copy:revoked` | `owner`, `token`, `permanently` | `api/reader_copies.py` (stopped, or deleted for good), `api/auth.py` (deleted with the account) |
| `app:startup` | `app` | `main.py` lifespan, after core is set up and before requests are served |
| `app:shutdown` | `app` | `main.py` lifespan, as the server stops |

Ordinary hooks go through `run_hooks`: an exception is logged and swallowed, so
the save goes on. Gate hooks go through `run_gate_hooks`: raise
`HTTPException` to refuse the request. Callbacks get keyword arguments; accept
`**kwargs` as well, since an event may gain arguments.

#### Reader copies — `services/reader_copy_service.py`, `services/reader_copy_source.py`

A reader copy is a script shared by a link that anyone can read and leave
feedback on: the whole script (the note's `paragraph` is null), a paragraph, or
words selected in one (`quote`, `quote_start`). It is `frozen` (the paragraphs as they stood when
shared) or `live` (the script as last saved, read again on every open, as the
writer who shared it, so it stops showing once they can no longer read it). A
copy may expire (`expires_at`); an expired copy answers 410, no longer counts
toward the limits, and works again if the writer extends it — which takes a
slot again, so it passes the same gate and limits as a new copy (402 past
them). A copy also carries what the writer asks of readers: `stage` (`rough`,
`first`, `revised`, `nearly_final`, or null) and `questions` (plain text, or
empty). For a plugin:

- `reader_copy_source.open_copy(token)` — a shared copy as a reader sees it,
  frozen or live. Raises `KeyError` (none, stopped, or its script unavailable),
  `reader_copy_service.ReaderCopyExpired`, or
  `shared_projects.ProviderUnavailable` when a live copy of a shared project
  cannot be checked just now (core's routes answer 503). It does not run the
  `reader_copy:check:open` gate; a plugin serving a copy another way runs its
  own check.
- `api.reader_copies.stop_sharing_source(owner, project_id=None, script_id=None)`
  — stop sharing every copy `owner` made of a project or script and fire
  `reader_copy:revoked` for each, for example when a host withdraws the
  writer's access.
- A shared-projects provider is asked about a live copy's writer as an
  `AuthUser` from the account database; on a server that cannot read it, the
  email and display name kept with the copy when it was made stand in.
- The `reader_copy:check:open` gate gets the `Request`, so a plugin can look
  for its own cookie or header (see the `reader-gate` slot). A 401 or 403 it
  raises reaches the reading page as is, and never touches the visitor's own
  sign-in.
- When `quota:check:create_reader_copy` refuses with a 403 whose `detail` is
  `{"error": ..., "message": ...}`, the Share a Reader Copy dialog shows the
  message as is, in place of its generic failure: write it for the writer,
  in their language, in at most 300 characters. Any other refusal gets the
  generic message.

#### Account limits — `backend/app/services/entitlements.py`

Each account's cloud limits come from server settings by default:
`FREE_PLAN_FILE_LIMIT` (cloud scripts, default 5), `FREE_PLAN_STORAGE_MB`
(total cloud storage, default 0), `MAX_UPLOAD_MB` (one asset, default 50),
`READER_COPIES_PER_SCRIPT` (reader copies shared at once from one script,
default 5) and `READER_COPIES_PER_USER` (from all the account's scripts,
default 5 × `FREE_PLAN_FILE_LIMIT`). Zero means unlimited. Their keys are
`CLOUD_FILES`, `STORAGE_BYTES`, `MAX_UPLOAD_BYTES`, `READER_COPIES_PER_SCRIPT`
and `READER_COPIES`. A plugin can supply limits per account instead:

```python
from app.services.entitlements import CLOUD_FILES, MAX_UPLOAD_BYTES, STORAGE_BYTES, Entitlements, set_entitlements_provider

def limits_for(user):                     # sync or async; None keeps the defaults
    return Entitlements("studio", "Studio", {CLOUD_FILES: None, STORAGE_BYTES: 20 * 1024**3})

set_entitlements_provider(limits_for)
```

`None` in `limits` means unlimited; keys left out keep the server default. If
the provider raises or returns an invalid limit or label, the server defaults
apply, so while a provider is failing every account has the default limits.
Creating, duplicating and device-syncing a script, uploading an asset and
restoring a version (which can bring deleted scripts back) are checked;
saving an existing script never is. Storage counts the files in each project,
but not its version history or the trash. The `quota:check:*` gates run
before the account's write lock is taken, so they are not atomic: a gate that
keeps its own count can let two simultaneous requests through. Core's own
limits are checked again inside the lock. Restoring a version runs the
create gate when it brings scripts back. A refusal is HTTP 402 with `error: "quota_exceeded"` and
`kind: "files" | "storage" | "upload" | "reader_copies_script" | "reader_copies"`.
The reader-copy limits are counted under the writer's own lock, so two copies
made at once cannot both pass them; copies no longer shared do not count. `GET /api/account/usage` reports what
the account uses against its limits, and Settings → Account shows it when any
limit is set.

#### Shared projects — `backend/app/services/shared_projects.py`

Every project lives in its owner's folder. A plugin that keeps a list of who
may use which project registers a provider, and the projects shared with an
account then appear in its project list beside its own, on every platform:

```python
from app.services.shared_projects import LiveJoin, SharedProject, set_shared_projects_provider

class Sharing:
    def shared_with(self, user):                          # projects shared with this account
        return [SharedProject(key="a1b2", owner_id="u-42", owner_name="Priya",
                              project_id="pilot", role="editor", can_create_scripts=True)]
    def shared_project(self, user, key): ...              # one of them, or None
    def live_script_ids(self, user, owner_id, project_id): ...   # scripts edited live
    def join(self, user, owner_id, project_id, script_id): ...   # LiveJoin(collab_token=...) or None

set_shared_projects_provider(Sharing())
```

Methods may be sync or async. A shared project's id is `~<key>`, so it never
clashes with the account's own projects. On it, every role can read; `editor`
can also change locations and upload assets; `can_create_scripts` allows new
scripts, which count against the owner's limits. `script_ids` limits which
scripts are visible; with it set, version history and finding locations in
every script are not available, and a script the account adds stays hidden
until the provider adds it to `script_ids`. Assets and the location list
belong to the whole project and are shown in full. Renaming, deleting, saving
scripts directly and checking in versions stay with the owner (403
`forbidden_in_shared_project`).

Scripts in a shared project, and the owner's own scripts the provider lists
in `live_script_ids`, are edited in a live session: the app opens them through
`POST /api/projects/{project_id}/scripts/{script_id}/join`, which returns the
provider's collaboration invite, and a direct save of one is refused with 409
`script_is_live`. Something must keep that live session saved to the owner's
file, as a host does in an ordinary session. Save it with
`script_service.update_script`: some fields of a script are only its owner's
(`OWNER_ONLY_SCRIPT_FIELDS` in `app/services/owner_only_fields.py`), are left
out of what the people it is shared with read, and are kept as stored unless
the call says `owner_save=True`. Without a provider, or when it
fails, nothing is shared, except that while `live_script_ids` is failing,
direct saves wait with 503 `sharing_unavailable` instead of risking a live
session being overwritten. With a provider registered, that applies to every
account's saves until it answers again, so keep it highly available. When a
direct save is refused because the script went live, the app keeps the
refused edits as a "(device copy)" screenplay beside it and opens the live
session.

Hooks must end up in core's `app.plugins` registry — it is the only one core
calls. A host with its own registration module forwards to it.

---

## 2. Where each extension shows up

| Extension | Rendered by | Props / notes |
|---|---|---|
| `menuItems` | `components/MenuBar.tsx` | `action(ctx)` gets `{ editor }`; `disabled`/`checked` may be functions of the same `ctx`. Also listed in Help → Find a command, by label and menu path, so give an item a label that makes sense on its own |
| panel `right-sidebar` | `components/PluginPanelTabs.tsx` | `{ editor }`; the panel and its tab strip sit side by side in a row of their own (also inside a workspace dock). Beside the page on wide screens, an overlay at ≤900px and full width at ≤480px (as the built-in side panels), under dialogs. Fill the height and scroll inside — see section 6. Open one by dispatching `new CustomEvent('plugin-panel:open', { detail: { panelId } })` on `document` (`PLUGIN_PANEL_OPEN_EVENT`), close with `'plugin-panel:close'` and the same `detail` |
| panel `toolbar` | `components/Toolbar.tsx` | `{ editor }`; the writer places it via toolbar customisation (`components/layout/BarsTab.tsx`, ids `plugin:<panel id>`) — it is not added automatically |
| panel `bottom-panel` | `components/PluginBottomPanels.tsx` | `{ editor }`; a tab strip above the status bar, the open panel above it at a height the writer drags or sets from the keyboard (remembered per device). Same open/close events as the sidebar. Nothing is drawn while no plugin has one |
| panel `status-bar` | `components/PluginBottomPanels.tsx` (`PluginStatusBarItems`) | `{ editor }`; drawn at the end of the status bar |
| panel `reader-gate` | `components/ReaderPage.tsx` | `{ token, status, detail, retry }`; on a reader copy's page when the server refuses it with 401 or 403 (a `reader_copy:check:open` gate), in place of core's message. `detail` is the server's; `retry(headers?)` loads the copy again, sending `headers` with this and every later request from the page. Requests also carry the site's cookies |
| panel `reader-page` | `components/ReaderPage.tsx` | `{ token, copy }`; at the top of a reader copy's page |
| panel `reader-copy-row` | `components/ReaderCopiesDialog.tsx` | `{ copy, refresh }`; under each copy in the writer's Reader Copies dialog. `refresh()` reloads the list |
| panel `text-field` | `components/IdeaInbox.tsx`, `components/RoomNotes.tsx` | `{ insertText, editor }`; beside a plain text box outside the script. `insertText(text)` adds text to the box; `editor` is the open script, or `null` on the project screens |
| panel `audio-clip` | `components/VoiceNotes.tsx` | `{ readClip, insertText, editor }`; beside a recording that has no text yet, such as a scene's voice note. `readClip()` resolves to the recording as a `Blob`; `insertText(text)` puts the text with it, and still finds it if the writer has moved to another scene |
| `routes` | `App.tsx` | an override can replace only `/projects`, `/project/:projectId` or `/settings` |
| `editorExtensions` | `components/ScreenplayEditor.tsx` | take effect the next time a script is opened |
| `importers` | `utils/importScreenplay.ts` | set `binary: true` for any archive/binary format |
| `exporters` | `components/MenuBar.tsx` (File → Export → Add-ons); `components/PluginExportDialog.tsx` for slow ones | return `Uint8Array` or `string`; core handles the save dialog. An export that takes a while sets `longRunning` (or `usesTableRead`, or `prepare`): core then opens its export dialog with the label and `description`, gives `export()` a `signal` (Cancel) and `progress(fraction, label)`, and keeps the file if the save prompt is cancelled. `prepare()` runs when the dialog opens, before any work: return `unavailable` (why it can't run here), `note` (what the writer will get) and, when the format depends on the platform, `extension`/`filterName`. `usesTableRead` adds the voice notices and gives `export()` `ctx.recordTableRead({ split, sink })`, with progress shown for you. A core older than these fields ignores them and calls `export()` straight away, without `signal`, `progress` or `recordTableRead`, so check `ctx.recordTableRead` (or `ctx.signal`) before relying on it and throw a clear message if it is missing |
| `reports` | `components/ReportsDialog.tsx`, beside `utils/scriptReports.ts` | CSV/PDF export comes for free; `barColumn` draws a bar beside one column's figures; a wide table sets `repeatColumns` to the leading columns that identify a row, and its PDF is split into sections that repeat them instead of being squeezed onto one page; `textColumn` names a column of running text, which wraps in the width the others leave in the PDF; `columnShares` (one figure per column) sets how the PDF divides the page between columns of prose; `rowImages` (a URL or `null` per row) puts a thumbnail before each row in the preview and the PDF; `numberFormat` (`Intl.NumberFormat` options) formats number cells and sets them to the right in the preview and the PDF, while CSV keeps the plain number; `money` says those figures are amounts of money, which the preview covers while the writer hides budget amounts, and lists any amounts written inside text cells so they are covered too (exports always have them); `portrait` turns the PDF's pages upright |
| `sceneActions` | `components/SceneDetailsPanel.tsx` | `run`, `available` and `preview` get a `PluginSceneActionContext` |
| `grammarProviders` | the grammar extension in the editor | positions are ProseMirror positions offset by `baseOffset`; respect the `AbortSignal` |
| add-on `settings` | `components/AddOnsSettingsSection.tsx` | `{ mode, registerSave }` — see the `PluginSettingsProps` doc comment |

---

## 3. Wiring plugins into a host repo

### Frontend: runtime plugins — a folder per plugin (web)

The simplest way to add a plugin to a web install, and the one that never
touches core: every plugin is a folder of its own in the server's plugins
directory, and the web app loads what it finds there each time it starts.

```
backend/plugins/                 (or OPENDRAFT_PLUGINS_DIR; kept apart from
  od-sidekick/                    backend/static, which build.sh recreates)
    plugin.json
    index.js
    index.css
```

```json
{ "id": "od-sidekick", "name": "Sidekick", "version": "0.1.0",
  "apiVersion": 1, "script": "index.js", "style": "index.css", "defaultEnabled": true }
```

- **Install:** copy the folder in — or link it: a symbolic link to a build
  elsewhere (`backend/plugins/od-sidekick -> ../OD-Sidekick/dist`) is a
  plugin folder like any other, its files confined to the folder it points at.
  **Remove:** delete it. **Hide from everyone:** rename it with a leading `_`
  (or `.`). Reload the page; the server needs no restart, and core's own build
  is never touched.
- Deployed plugins appear in **Settings → Add-ons** when the web app next
  loads. Whether one starts on is decided, first match wins, by:
  1. the writer's own saved choice in that browser;
  2. the administrator's default, set under **Admin Console → Add-ons** (kept in
     `plugin-defaults/` under `OPENDRAFT_DATA_DIR`);
  3. the manifest's `defaultEnabled` (`true` or `false`);
  4. with none of these, the plugin itself: a plain plugin starts **on**, as
     deployed plugins always did before they became add-ons, and one that sets
     `optIn: true` starts off.

  **A default never turns on an add-on that has to ask the writer first** — one
  that has a `settings` screen, or declares `privacy` (or `privacyKey`) without
  also setting `staysOnDevice: true` (for an add-on whose privacy statement says
  nothing leaves the device, e.g. "makes no network requests"). Such an
  add-on stays off until the writer turns it on in Settings → Add-ons, where the
  dialog shows what leaves the device and asks for its settings; a default of on
  only marks it as suggested (`pluginRegistry.isAddOnSuggested(id)`). The same
  holds for add-ons built into the app.
- The folder's name must be the plugin's `id` (lower-case letters, digits,
  hyphens). `script` and `style` are paths inside the folder; `style` is
  optional.
- `apiVersion` is the runtime plugin API the plugin was built for. The server
  and the app skip a plugin that needs a newer one than they offer.

**How core loads them** (`backend/app/frontend_plugins.py`,
`frontend/src/plugins/runtimeLoader.ts`): `GET /api/plugins` lists the valid
folders (anything malformed is logged and skipped) and `/plugins/<id>/…`
serves their files — only for a plugin that list includes (not a `_` folder or
one with a missing or broken `plugin.json`), never a hidden file or folder
(`.git`, `.env`, anything starting with `.`), and never anything resolving
outside the plugin's folder. Keep what a plugin needs at run time in visible
files inside its folder. Before its first render the web app adds each style
sheet and script, waiting at most a few seconds in all. A style sheet whose
script fails to load, or loads without registering a plugin under its id, is
removed again. An add-on that is off keeps its sheet on the page but switched
off (`disabled`), and switched back on with the add-on, so turning it on needs
no reload; still, scope your selectors to your own elements. **Nothing a plugin does can
stop the app from starting:** a plugin's script only hands core a function,
which core runs inside `try/catch`; a plugin that throws, a missing script, a
slow or old server — each is logged and skipped. A plugin already built into
the app (below) is not loaded twice.

**Shared modules (API version 1).** A runtime plugin must not bundle its own
React, ProseMirror or i18next — two copies break hooks, editor state and
translations. Core publishes these modules as globals, and the plugin's build
leaves them out and reads them from there
(`frontend/src/plugins/runtimeHost.ts`):

| Import | Global |
|---|---|
| `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client` | `__ODP_react`, `__ODP_react_jsx_runtime`, … |
| `@tiptap/core`, `@tiptap/react`, `@tiptap/pm/state`, `/model`, `/view`, `/transform` | `__ODP__tiptap_core`, `__ODP__tiptap_pm_state`, … |
| `i18next`, `react-i18next` | `__ODP_i18next`, `__ODP_react_i18next` |
| `@core/plugins/registry`, `@core/plugins/host`, `@core/i18n`, `@core/components/Toast` | `__ODP__core_plugins_registry`, … |

The global's name is `__ODP_` plus the import with every character other than
a letter or digit turned into `_`. Everything else the plugin uses it bundles
itself (react-icons, its own code). Nothing else from core is available at
run time: import only these four `@core/…` modules, and import them
statically (`import()` of a core module does not work in a runtime plugin).

**Building one** — a Vite library build to a single IIFE script, the shared
modules external, and the script wrapped so that loading it runs nothing
(OD-Sidekick's `vite.runtime.config.ts`, `npm run package`, is the full
version, with a check that fails the build on any other `@core/…` import):

```ts
build: {
  lib: { entry: 'src/register.ts', formats: ['iife'], name: 'MyPlugin', fileName: () => 'index.js', cssFileName: 'index' },
  rollupOptions: {
    external: (id) => SHARED.has(id),                         // the table above
    output: {
      globals: (id) => `__ODP_${id.replace(/[^a-zA-Z0-9]/g, '_')}`,
      banner: `(globalThis.__OPENDRAFT_PLUGIN_QUEUE__ = globalThis.__OPENDRAFT_PLUGIN_QUEUE__ || []).push(["my-plugin", function () {`,
      footer: '}]);',
    },
  },
},
```

Then write `plugin.json` beside `index.js` and `index.css`, and that folder is
the plugin.

**Limits.** Runtime plugins are for the web app: the desktop and mobile apps
have no server to load them from, and the stores do not allow code downloaded
at run time. Ship to the apps with a build-time plugin (next section) — the
same `src/register.ts` serves both. A runtime plugin's script runs with the
app's full rights: install only plugins you trust.

### Frontend: build-time plugins (desktop, mobile, and web builds)

Core compiles plugins from other folders into its own build when
`OPENDRAFT_PLUGINS` names their entry modules (`frontend/vite.plugins.ts`).
An entry is a module that calls `pluginRegistry.register(...)` when imported;
`main.tsx` imports every entry first, through `virtual:opendraft-plugins`, so
plugins are registered before anything renders. Unset, nothing changes.

```bash
# one entry; several are separated by ":" (";" on Windows)
OPENDRAFT_PLUGINS=$PWD/../my-plugin/src/register.ts npm run dev     # in core/frontend
OPENDRAFT_PLUGINS=$PWD/../my-plugin/src/register.ts npm run build
OPENDRAFT_PLUGINS=$PWD/my-plugin/src/register.ts frontend/node_modules/.bin/tauri build   # in core/
```

What core does for a plugin it builds in:

- `@core/…` imports resolve to `frontend/src/…`.
- Package imports (`react`, `@tiptap/pm/state`, `react-i18next` …) from the
  plugin's files resolve from **core's** `node_modules`, as if core had made
  them — one copy of React, ProseMirror and i18next in the bundle, whatever the
  plugin's own folder holds. A package core does not have comes from the
  plugin's own `node_modules` (run `npm ci` in the plugin's folder before the
  build); one found in neither is a build warning.
- Packages the plugin brings get the same for the packages that must be shared
  (React, ReactDOM, `@tiptap/*`, `prosemirror-*`, i18next, react-i18next, the
  router, Yjs): npm 7+ installs a dependency's peers, such as `react` for
  `react-dropzone` or `@tiptap/pm` for a TipTap extension, into the plugin's
  `node_modules`, and those imports are sent to core's copy whenever core has
  the package. Their other imports resolve as npm installed them. A package
  linked in with `npm link` lives outside the plugin's folder and is not
  covered, so install it normally before a build.
- The same resolution applies inside the plugin's **Web Workers**
  (`new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })`):
  core runs the resolver for worker bundles too, so a worker gets the browser
  build of a package, not its Node one.
- A plugin that runs models with transformers.js points it at the ONNX Runtime
  WASM core bundles: `configureBundledOnnxWasm(env, self.location.href)` from
  `@core/services/onnxWasm`. The package's `exports` map hides the file from a
  plugin, and fetching it from a CDN instead would be downloading code.
- The dev server may serve the plugin's folder (the nearest one above the
  entry with a `package.json`).

Because the same variable works with every core build command, the **desktop
and mobile apps** get the plugin exactly like the web app: `tauri build`,
`tauri android build` and `build-ios-device.sh` all run core's Vite build. The
code is compiled in, never downloaded, which App Store guideline 2.5.2
requires. OD-Sidekick's `vite.config.ts` and `scripts/build-app.sh` are the
worked example.

Official releases build OD-Sidekick in this way on every platform. Release CI
checks it out into `build-plugins/` and sets `OPENDRAFT_PLUGINS`
(`docs/RELEASE.md`, "Add-ons built into every platform"). A change to a core
module Sidekick imports through `@core/…` therefore reaches the release
build. Check it against OD-Sidekick before tagging.

For unit tests outside core, resolve package imports the same way in the test
runner (OD-Sidekick's `core.config.ts`) and use core's `src/test/setup.ts` as a
setup file.

### Frontend: a separate host app

A host may keep its own Vite app instead of using build-time plugins:

```
host/
  core/                         ← OpenDraft as a git submodule
  host-frontend/                ← Vite app: vite.config.ts, src/main.tsx, src/plugins.ts
  host-backend/                 ← FastAPI entry that imports core's app
  plugins/<id>/frontend/index.ts   ← default-exports an OpenDraftPlugin
  plugins/<id>/backend/router.py   ← exports `router` (optional)
```

- **Alias** `@core` → `core/frontend/src`, and point `react`, `react-dom`,
  `react-router-dom`, `zustand` and `react-icons` at the host's `node_modules`.
- **Dedupe** every TipTap, ProseMirror and Yjs package (`@tiptap/*`,
  `prosemirror-*`, `yjs`, `y-prosemirror`, `y-protocols`). With two copies,
  the editor crashes with `Cannot read properties of undefined (reading
  'localsInner')`. The full list for Vite's `resolve.dedupe`:
  `@tiptap/core`, `@tiptap/pm`, `@tiptap/react`, `@tiptap/starter-kit`,
  `prosemirror-state`, `prosemirror-view`, `prosemirror-model`,
  `prosemirror-transform`, `prosemirror-commands`, `prosemirror-keymap`,
  `prosemirror-history`, `prosemirror-inputrules`, `prosemirror-schema-list`,
  `prosemirror-dropcursor`, `prosemirror-gapcursor`, `prosemirror-tables`,
  `prosemirror-trailing-node`, `yjs`, `y-prosemirror`, `y-protocols`.
- Allow Vite to serve files from the host root (`server.fs.allow`), since core
  and plugins live outside the frontend folder.
- **Register before render.** The entry file imports a `plugins.ts` that calls
  `pluginRegistry.register(...)` for each plugin, *then* calls
  `initStorage()` from `@core/services/api` and renders the app.
- **One registry.** Import from `@core/plugins/registry`, or from a host file
  that re-exports all of it (`export * from '@core/plugins/registry'`). There must be a single
  `pluginRegistry` instance in the bundle.

A separate host app does not reach the desktop or mobile apps; build-time
plugins do.

### Backend

1. Put `core/backend` first on `sys.path` and load `core/backend/.env` before
   anything imports `app.config` (auth reads `COLLAB_JWT_SECRET` at import time).
2. Load each plugin's `router.py` and call core's
   `app.plugins.register_router(name, router)` / `register_hook(...)`.
3. `from app.main import app` and serve that.

A host that mounts routers after importing the app has to move the SPA
catch-all route behind them and forward its hooks to core. Calling core's
`register_router` before the import avoids both.

---

## 4. Platform limits

- **No Python backend in the apps.** The desktop (macOS, Windows, Linux),
  iOS and Android builds use local SQLite through Tauri; there is no sidecar.
  Backend routers and hooks run only on the web/server version. A plugin that
  must work in the apps does its work in the frontend, or calls a server of
  its own over the network (which makes it an opt-in add-on — see section 5).
- **No other mobile platform's name in UI text.** No "Android" in text the iOS
  or Mac app shows, and no "iOS", "iPhone" or "iPad" in text the Android app
  shows: App Review rejects it (guideline 2.3.10). Use neutral words ("phones
  and tablets", "the mobile app").
- Phones: don't rely on swipes from the bottom edge (they clash with the home
  gesture); reveal UI with a tap.
- **Dragging text out of the editor** works with a mouse, but touch web views
  (phones, tablets) rarely start a drag from selected text. Give every drag a
  tap or menu equivalent.
- **Drag and drop is HTML5 everywhere**, the desktop apps included: core turns
  Tauri's native drag-drop handler off, so plugin drop targets receive the
  normal `dragenter` / `dragover` / `drop` events. Files dropped on the window
  arrive as `dataTransfer.files`; a drop target that takes files calls
  `preventDefault()` on the drop, or core's window-level handler imports the
  file as a script.

---

## 5. Rules every plugin follows

- **Off-device data means opt-in.** Anything that sends the writer's words off
  the device (AI above all) sets `optIn: true` and a plain `privacy` sentence
  saying what leaves and where it goes. While an add-on is off, core withholds
  all of its menu items, panels, editor extensions, importers, exporters,
  reports, scene actions and grammar providers. Ask for settings (keys,
  addresses) in its `settings` screen, shown when the writer turns it on.
  OpenDraft never makes that choice for the writer, and neither does a default:
  an add-on with `settings`, or with `privacy` but not `staysOnDevice: true`,
  is never started by a manifest's or an administrator's default, or by a
  default of its own (`defaultEnabled: true` on the plugin, which applies when
  the writer has made no choice and no administrator or manifest default is
  set). Set `staysOnDevice` only when nothing it handles leaves the device.
  Sidekick, which every release builds in, sets neither: it is `optIn` with a
  privacy statement (it makes no network requests), so it stays off until the
  writer turns it on in Settings → Add-ons, like the other add-ons.
- **Translations.** `label`/`name` is the English default. To translate, call
  `addPluginResources('<plugin-id>', { en: {...}, es: {...} })` from
  `frontend/src/i18n` and set `labelKey: '<plugin-id>:menu.export'`. Resolve
  text when rendering, never at import time (getters, as the built-in add-ons
  do), so it follows the writer's language. `addPluginResources` is safe to
  call while registering: words added before the app starts i18next are held
  and applied as it starts.
- **Handle errors with a message.** A throw from `onActivate` leaves the add-on
  off and shows the message to the writer; a failing hook is only logged.
  Catch your own errors in components, importers and exporters and tell the
  writer what went wrong.
- **Don't fork core.** Never edit core to fit one plugin. A missing extension
  point is added to OpenDraft as a general-purpose hook, then used.
- **Product-specific features stay out of OpenDraft.** They live in the plugin's or host's own repo.

---

## 6. Working with the editor and panels

What building OD-Sidekick taught, in the order a plugin meets it. The
Sidekick's `src/script.ts` and `src/ui/` are the worked code.

### Panels

- **Fill the height and scroll inside.** The panel component gets a box the
  height of the window. Give its root `height: 100%`, `display: flex;
  flex-direction: column`, and let only the body scroll (`flex: 1;
  min-height: 0; overflow-y: auto`). A panel that grows with its content
  pushes everything after it off the screen.
- **Leave room for core's buttons.** Core draws its pop-out and close buttons
  over the panel's top end corner. Keep a fixed header with about `64px` of
  end padding, rather than scrolling content under them.
- **Don't set your own `z-index` or `position: fixed`** on the panel. Core
  makes it an overlay on narrow screens, keeps it under dialogs (z-index
  2900; dialogs are 3000) and clears the status bar on phones.
- **Use the theme.** Core's `--fd-*` variables (`--fd-text`,
  `--fd-text-muted`, `--fd-border`, `--fd-accent`, `--fd-input-bg`,
  `--fd-overlay-subtle` …) follow the light and dark themes. Text shown as
  it is on the page uses the page's own colours: `--fd-page-bg` and
  `--page-ink`.
- Open your panel with `document.dispatchEvent(new CustomEvent('plugin-panel:open',
  { detail: { panelId } }))`. Tell the writer something briefly with
  `showToast` from `@core/components/Toast`.
- A status-bar item should return `null` when it has nothing to say.

### Taking text from the script

- **Keep the element.** `state.doc.slice(from, to)` drops the paragraph's
  node when the selection stays inside one element, so a line of dialogue
  comes back as bare text. Pass `includeParents`:

  ```ts
  const slice = state.doc.slice(from, to, true);   // what ProseMirror's own drag uses
  const json = slice.toJSON();                      // { content, openStart, openEnd } — store this
  const back = Slice.fromJSON(editor.schema, json); // and rebuild with the script's schema
  ```

- **Store JSON, not HTML.** To show stored content with its formatting, build
  it with the script's own serializer — `DOMSerializer.fromSchema(editor.schema)
  .serializeFragment(Fragment.fromJSON(schema, content))` — never by setting
  `innerHTML` from stored data. It carries core's element classes, so core's
  screenplay CSS draws it; set `--script-scale` / `--indent-scale` on a
  wrapper to show it smaller. If the schema cannot read it (an element type
  the script no longer has), show the plain text.
- **Finding it again:** positions change with every edit, and an FDX or
  Fountain round trip renumbers everything. Search for the text, first in the
  scene it came from (a scene heading's `sceneUid` attr, then its heading
  text), and fall back to that scene's heading.
- ProseMirror reads the page's selection only **while the editor has focus**
  (this matters to tests that set a DOM selection by script).

### Putting text into the script

- Insert whole elements below the element the cursor is in, not into it. A
  stored slice that was "open" (selected from inside an element) re-inserted
  open is glued onto the neighbouring element:

  ```ts
  const nodes = Fragment.fromJSON(schema, stored.content);
  const at = state.selection.$to.after(1);          // after the top-level element
  const index = state.doc.resolve(at).index();
  if (state.doc.canReplace(index, index, nodes)) view.dispatch(state.tr.insert(at, nodes));
  else view.dispatch(state.tr.replaceRange(state.selection.to, state.selection.to, Slice.fromJSON(schema, stored)));
  ```

### Scrolling to a place in the script

`tr.scrollIntoView()` does **not** move OpenDraft's paginated, zoomable page,
and `view.focus()` can jump it. Select, focus without scrolling, then scroll
the page's container yourself — as core's scene navigator does
(`SceneNavigator.goToScene`):

```ts
view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
(view.dom as HTMLElement).focus({ preventScroll: true });
requestAnimationFrame(() => {
  const container = nearestScrollingAncestor(view.dom);   // the editor's scroll box
  const box = container.getBoundingClientRect();
  const top = container.scrollTop + (view.coordsAtPos(from).top - box.top) - container.clientHeight / 3;
  container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
});
```

### Drag and drop

- Drag and drop is HTML5 on every platform (section 4). A drop target calls
  `preventDefault()` on `dragover` to accept, and on `drop` calls both
  `preventDefault()` and `stopPropagation()` so core's file-import handling
  leaves it alone.
- Read a drag out of the script from `editor.view.dragging?.slice` first: it
  is exact, with marks. For a drag from elsewhere, parse `text/html` through
  the script's schema inside an inert `<template>`
  (`DOMParser.fromSchema(schema).parseSlice(template.content)`), then fall
  back to `text/plain`. A drop outside the editor copies; the script keeps its
  text.
- Show where a drop will land: light the target under the pointer, and
  outline the whole drop area while a drag is over it (count
  `dragenter`/`dragleave`, which fire for every child).
- **Every drag needs another way.** Touch screens rarely drag selected text,
  so offer a tap (tapping a target acts on the current selection) and a menu
  item.

### Menus and keys

- `shortcut` is only the text shown in the menu; write it the platform's way
  (`⌥⌘T` on Apple keyboards, `Ctrl+Alt+T` elsewhere). Bind the keys with a
  TipTap `Extension` in `editorExtensions` — key bindings only, never nodes
  or marks. Avoid combinations macOS takes (⌘⌥H hides other apps).
- Give a top-level menu item an `icon`, or it sits out of line with core's.
- `children` and `label` may be getters, so a submenu can follow the script
  (the Sidekick lists the script's own task types). `disabled` can be a
  function of `{ editor }`.

### Touch screens and phones

- Don't focus a text field by yourself on a touch screen: it raises the
  on-screen keyboard over the panel. Check `matchMedia('(pointer: fine)')`.
- Make targets bigger under `@media (pointer: coarse)` — about 38px high.
- Word help for the device: "drag it onto a type or tap one" with a mouse,
  "tap a type" on touch.

### Testing

- Unit-test against core itself: a fresh `new PluginRegistry()`, core's
  `src/test/setup.ts` as the setup file, and core's real schema from
  `src/test/screenplaySchema.ts` (`testSchema`, `block`) for anything that
  works on `EditorState`.
- Browsers under automation do not start a native drag of selected text from
  synthetic mouse input (WebKit and Chrome alike). Dispatch the drag events
  instead: `dragstart` on the selected text runs ProseMirror's real handler
  (it fills the `DataTransfer`), then `dragenter` / `dragover` / `drop` on
  your target with that same `DataTransfer`. Check the real gesture by hand
  in the desktop app before shipping.
- Core adds some text a moment after a script loads (automatic `(CONT'D)`),
  so compare element text with that left out, not the editor's `innerText`.
- OD-Sidekick's `test-script/e2e.mjs` runs the built app in Chrome without a
  server (request interception) and covers filing, a Fountain round trip,
  Go to, file drops and the phone layout. `test-script/runtime-e2e.mjs` does
  the same for the runtime plugin: plain core loading the folder, starting
  without it, and starting beside broken plugins. Core's
  `test-script/check_frontend_plugins.py` checks the server side in-process.

---

## 7. Examples to copy

- `frontend/src/addons/dictation/` — a complete opt-in add-on: right-sidebar
  panel, Tools menu item, settings form, translated text, per-platform privacy
  wording.
- `frontend/src/addons/ai-assistant/` — an opt-in add-on that talks to a
  server the writer chooses, with stored settings and error messages.
- `frontend/src/plugins/registry.test.ts` and `frontend/src/plugins/addons.test.ts`
  — unit tests against a fresh `new PluginRegistry()`, including add-on
  on/off behaviour and translations.
- **OD-Sidekick** (a sibling repo) — a complete frontend plugin built in with
  `OPENDRAFT_PLUGINS`: a right-sidebar panel that takes drops from the editor,
  a status-bar item, a Tools submenu, keyboard shortcuts, a report, an
  exporter, translations, and its data kept in the script with
  `setDocumentData`; plus unit tests against core and desktop/mobile builds.

A minimal plugin:

```ts
import { pluginRegistry, type OpenDraftPlugin } from '@core/plugins/registry';

const plugin: OpenDraftPlugin = {
  id: 'word-count-report',
  name: 'Word Count Report',
  version: '0.1.0',
  reports: [{
    id: 'word-count',
    label: 'Words per scene',
    build: ({ doc, title }) => ({
      title: `${title} — words per scene`,
      columns: ['Scene', 'Words'],
      rows: [], // walk `doc` (ProseMirror JSON) and fill this in
    }),
  }],
};

pluginRegistry.register(plugin);
```

---

## 8. Running and testing

- A host app runs its own dev servers, with `/api` proxied from its frontend
  to its backend.
- Frontend unit tests: `npx vitest run` (core uses Vitest; `npm test` in
  `core/frontend`).
- Before shipping, open the editor on web, desktop and at least one mobile
  build if the plugin is meant to run there.
