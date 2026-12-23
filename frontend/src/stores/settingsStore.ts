import { create } from 'zustand';
import { clearSignedOutAccount, recordSignedOutAccount } from '../services/signedOutAccount';
import { parseShortcut } from '../utils/shortcuts';
import { DEFAULT_ELEMENT_MENU_SHORTCUT } from '../utils/elementMenu';
import { normalizeMacros, type Macro } from '../utils/macros';
import { normalizeShortcutOverrides, shortcutForCommand, type ShortcutCommandId } from '../utils/keyboardShortcuts';
import { normalizeExportPresets, type ExportPreset } from '../utils/exportPresets';
import { DEFAULT_FOLLOW_UP_WEEKS, MAX_FOLLOW_UP_WEEKS, clampFollowUpWeeks } from '../utils/submissionTracker';
import { normalizeSmartTypeLists, type SmartTypeLists } from '../utils/smartTypeLists';

export interface CollabUser {
  id: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  /** Optional — only present from the collab server; the backend's lighter
   *  /api/auth/me payload omits it. Defaults to false when missing. */
  twoFactorEnabled?: boolean;
}

export interface CollabAuth {
  accessToken: string | null;
  refreshToken: string | null;
  user: CollabUser | null;
}

interface SettingsState {
  // Collab server URL (ws:// or wss://)
  collabServerUrl: string;
  setCollabServerUrl: (url: string) => void;

  // Collab auth state
  collabAuth: CollabAuth;
  setCollabAuth: (auth: CollabAuth) => void;
  /**
   * Drop the stored session. Unless `deliberate` (the writer signed out or
   * deleted the account), the account's email is remembered so the sign-in
   * forms can say the session ended and offer it back — but only while the
   * writer has "Remember email" on for this device (see signedOutAccount.ts).
   */
  clearCollabAuth: (opts?: { deliberate?: boolean }) => void;

  // Whether the persisted token has been verified against the server during
  // this app session. Always starts false — a stored token alone never proves
  // "logged in" if the server hasn't confirmed it yet (e.g. offline boot).
  authVerified: boolean;
  setAuthVerified: (verified: boolean) => void;

  // Default invite expiry (hours)
  defaultInviteExpiry: number;
  setDefaultInviteExpiry: (hours: number) => void;

  // Settings dialog open state
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;

  // Script-format preferences — which templates show up in the new-script picker.
  // Stored as template ids: system formats (INDUSTRY_STANDARD_ID, MULTICAM_SITCOM_ID,
  // ...) and the ids of the writer's own custom templates.
  enabledScriptFormats: string[];
  setEnabledScriptFormats: (ids: string[]) => void;

  // The format the New Screenplay picker opens on — a built-in format or one of
  // the writer's own. It orders and preselects the picker; it never replaces
  // it, because several enabled formats mean the next script could be any of
  // them. null = no preference. Kept inside `enabledScriptFormats`; an id that
  // is not enabled is dropped rather than honoured.
  defaultScriptFormat: string | null;
  setDefaultScriptFormat: (id: string | null) => void;

  // True once the user has seen and confirmed the first-run format-preferences dialog.
  // Until then, the New Screenplay action opens the prefs dialog instead of going straight in.
  formatPreferencesInitialized: boolean;
  setFormatPreferencesInitialized: (v: boolean) => void;

  // ── Automatic backups ─────────────────────────────────────────────────
  /** Master switch for timed snapshots to `backupFolder`. */
  backupEnabled: boolean;
  setBackupEnabled: (v: boolean) => void;
  /**
   * Handle for the folder snapshots are written to; '' = not chosen.
   *
   * An absolute path on desktop, a security-scoped bookmark on iOS, a SAF tree
   * URI on Android — see backupService. Only the first of those is fit to show
   * a writer, which is what `backupFolderLabel` is for.
   */
  backupFolder: string;
  setBackupFolder: (handle: string, label?: string) => void;
  /** Human-readable name of the backup folder, for the settings screen. */
  backupFolderLabel: string;
  /** Minutes between automatic snapshots. */
  backupIntervalMinutes: number;
  setBackupIntervalMinutes: (m: number) => void;
  /** Automatic snapshots kept per script; 0 = keep all. Manual ones are never pruned. */
  backupRetentionCount: number;
  setBackupRetentionCount: (n: number) => void;
  /** Embed referenced images so a restore is complete (at the cost of size). */
  backupIncludeImages: boolean;
  setBackupIncludeImages: (v: boolean) => void;
  /** Also snapshot documents that were never saved to the library. */
  backupUnsavedDocs: boolean;
  setBackupUnsavedDocs: (v: boolean) => void;

  // ── Saving ────────────────────────────────────────────────────────────
  /**
   * Whether a script in the library is saved on a timer and when the writer
   * leaves it. Off means nothing is written until they save — leaving,
   * switching scripts or closing the window asks first instead (issue #135).
   * The crash-recovery snapshot runs either way.
   */
  autoSaveLibrary: boolean;
  setAutoSaveLibrary: (v: boolean) => void;
  /**
   * Whether a file opened from disk is written back on the same timer. Off by
   * default: Save to File rewrites the writer's own file, and in another
   * application's format that rewrite can lose what the format cannot hold, so
   * doing it unasked is opt-in.
   */
  autoSaveFiles: boolean;
  setAutoSaveFiles: (v: boolean) => void;
  /** Seconds between auto-saves, for both of the above. */
  autoSaveIntervalSeconds: number;
  /** Weeks without a reply before the Submissions tab suggests following up. Per device. */
  followUpWeeks: number;
  setFollowUpWeeks: (weeks: number) => void;
  setAutoSaveIntervalSeconds: (s: number) => void;
  /**
   * Folder new projects are created in, each in a subfolder of its own;
   * '' = new projects live in the library only. Desktop only (issue #135).
   */
  defaultProjectFolder: string;
  setDefaultProjectFolder: (path: string) => void;
  /** Format scripts in a project folder are written in: odraft, fountain or fdx. */
  defaultFileFormat: string;
  setDefaultFileFormat: (format: string) => void;

  smartTypeLists: SmartTypeLists;
  setSmartTypeLists: (lists: SmartTypeLists) => void;

  // ── Editing ───────────────────────────────────────────────────────────
  /**
   * Whether Enter on a blank line offers the element menu. Off means Enter is
   * always a plain new line, for writers who format by muscle memory — the same
   * switch Final Draft ships as "Show SmartType Window", Movie Magic as "Enable
   * Quick Entry" and WriterDuet as "Show line type select on enter" (issue #100).
   */
  elementMenuOnEnter: boolean;
  setElementMenuOnEnter: (v: boolean) => void;
  /** Curly quotes and em dashes as you type (editor/smartPunctuation). Off by default. */
  smartPunctuation: boolean;
  setSmartPunctuation: (v: boolean) => void;
  /** When a screenplay changed here and in the cloud, combine edits that do
   * not touch the same lines without asking. Off: every one goes to the merge
   * dialog for review. */
  autoMergeEdits: boolean;
  setAutoMergeEdits: (v: boolean) => void;
  /**
   * Shortcut that opens the element menu anywhere, blank line or not, in
   * ProseMirror notation (`Alt-Enter`, `Mod-Shift-e`). '' turns it off. It is
   * the way to the menu for anyone who has turned the Enter route off, and the
   * only way to it from a line that already has text on it (issue #100).
   */
  elementMenuShortcut: string;
  setElementMenuShortcut: (spec: string) => void;
  /**
   * Remapped app shortcuts (utils/keyboardShortcuts): only the ones that
   * differ from the default; '' turns one off. Per device, like macros.
   */
  shortcutOverrides: Partial<Record<ShortcutCommandId, string>>;
  setCommandShortcut: (id: ShortcutCommandId, spec: string) => void;
  /** Replace every change at once (importing a shortcuts file). */
  setShortcutOverrides: (overrides: Partial<Record<ShortcutCommandId, string>>) => void;
  resetShortcuts: () => void;
  /** The writer's macros (utils/macros), in menu order. Per device, not per script. */
  macros: Macro[];
  setMacros: (macros: Macro[]) => void;
  /** A project's Export Scripts… choices kept by name (utils/exportPresets). Per device. */
  exportPresets: ExportPreset[];
  setExportPresets: (presets: ExportPreset[]) => void;
  /**
   * Whether File → Print prints the exported PDF rather than the page.
   *
   * On by default, and the reason is fidelity. The editor draws its page turns
   * rather than making them, so printing the page asks the browser to
   * paginate the script a second time by its own rules — and it put the page
   * turns somewhere else, which in a screenplay is a change to the script. The
   * PDF is laid out page by page by the exporter, so printing it gives the
   * pages the writer has been looking at, and the same document anyone sent
   * the export would read. Off falls back to the web view's own print dialog,
   * which is faster on a long script and is what the browser's own margin and
   * scaling controls apply to.
   *
   * Only consulted where there is a print dialog to fall back to. iOS and
   * Android have none and have always printed the PDF — see printRoute().
   */
  printViaPdf: boolean;
  setPrintViaPdf: (v: boolean) => void;

  /**
   * Print text colours and highlights in PDFs (#226) — the "Text colors and
   * highlights" box in File → Export → PDF. The dialog opens on the writer's
   * last answer, and every other PDF (print, revised pages, sides) follows it
   * too, since none of those has a dialog of its own to ask in. On by default:
   * the PDF shows what the page shows, as the Word export does.
   */
  pdfTextColors: boolean;
  setPdfTextColors: (v: boolean) => void;

  /**
   * The writer's last answer to "Act and sequence colours" in Export PDF, which
   * print, revised pages and sides follow too. Null until first answered: those
   * then follow View → Highlights → Act and Sequence Colours.
   */
  pdfStructureBands: boolean | null;
  setPdfStructureBands: (v: boolean) => void;

  /**
   * Write highlights to Word as shading in their exact colours (#226), rather
   * than as Word's own highlights in the nearest of its colours. Off by
   * default: only a real highlight is one Word's highlighter can remove, and
   * a writer opening the file in Word expects to be able to.
   */
  docxExactHighlights: boolean;
  setDocxExactHighlights: (v: boolean) => void;
}

const STORAGE_KEY_URL = 'opendraft:collabServerUrl';
const STORAGE_KEY_AUTH = 'opendraft:collabAuth';
const STORAGE_KEY_EXPIRY = 'opendraft:defaultInviteExpiry';
const STORAGE_KEY_FORMATS = 'opendraft:enabledScriptFormats';
const STORAGE_KEY_DEFAULT_FORMAT = 'opendraft:defaultScriptFormat';
const STORAGE_KEY_FORMATS_INIT = 'opendraft:formatPreferencesInitialized';
const STORAGE_KEY_BACKUP_ENABLED = 'opendraft:backupEnabled';
const STORAGE_KEY_BACKUP_FOLDER = 'opendraft:backupFolder';
const STORAGE_KEY_BACKUP_FOLDER_LABEL = 'opendraft:backupFolderLabel';
const STORAGE_KEY_BACKUP_INTERVAL = 'opendraft:backupIntervalMinutes';
const STORAGE_KEY_BACKUP_RETENTION = 'opendraft:backupRetentionCount';
const STORAGE_KEY_BACKUP_IMAGES = 'opendraft:backupIncludeImages';
const STORAGE_KEY_BACKUP_UNSAVED = 'opendraft:backupUnsavedDocs';
const STORAGE_KEY_AUTO_SAVE_LIBRARY = 'opendraft:autoSaveLibrary';
const STORAGE_KEY_AUTO_SAVE_FILES = 'opendraft:autoSaveFiles';
const STORAGE_KEY_AUTO_SAVE_INTERVAL = 'opendraft:autoSaveIntervalSeconds';
const STORAGE_KEY_FOLLOW_UP_WEEKS = 'opendraft:followUpWeeks';
const STORAGE_KEY_DEFAULT_PROJECT_FOLDER = 'opendraft:defaultProjectFolder';
const STORAGE_KEY_DEFAULT_FILE_FORMAT = 'opendraft:defaultFileFormat';
const STORAGE_KEY_ELEMENT_MENU_ON_ENTER = 'opendraft:elementMenuOnEnter';
const STORAGE_KEY_SMART_PUNCTUATION = 'opendraft:smartPunctuation';
const STORAGE_KEY_AUTO_MERGE_EDITS = 'opendraft:autoMergeEdits';
const STORAGE_KEY_PRINT_VIA_PDF = 'opendraft:printViaPdf';
const STORAGE_KEY_PDF_TEXT_COLORS = 'opendraft:pdfTextColors';
const STORAGE_KEY_PDF_STRUCTURE_BANDS = 'opendraft:pdfStructureBands';
const STORAGE_KEY_DOCX_EXACT_HIGHLIGHTS = 'opendraft:docxExactHighlights';
const STORAGE_KEY_ELEMENT_MENU_SHORTCUT = 'opendraft:elementMenuShortcut';
const STORAGE_KEY_MACROS = 'opendraft:macros';
const STORAGE_KEY_SHORTCUTS = 'opendraft:shortcuts';
const STORAGE_KEY_EXPORT_PRESETS = 'opendraft:exportPresets';
const STORAGE_KEY_SMARTTYPE = 'opendraft:smartTypeLists';

export const BACKUP_INTERVAL_OPTIONS = [5, 10, 15, 30, 60] as const;
/** 0 means "keep every snapshot". */
export const BACKUP_RETENTION_OPTIONS = [10, 25, 50, 100, 0] as const;

export const AUTO_SAVE_INTERVAL_OPTIONS = [15, 30, 60, 120, 300] as const;

const DEFAULT_BACKUP_INTERVAL_MINUTES = 10;
const DEFAULT_AUTO_SAVE_INTERVAL_SECONDS = 30;
const MIN_AUTO_SAVE_INTERVAL_SECONDS = 5;
const MAX_AUTO_SAVE_INTERVAL_SECONDS = 3600;
const DEFAULT_BACKUP_RETENTION = 25;

/**
 * Read a stored integer, clamped into a sane range.
 *
 * Corrupted or hand-edited localStorage must never yield a 0ms timer interval
 * or a negative retention count, so every read goes through this rather than a
 * bare parseInt.
 */
function loadClampedInt(key: string, fallback: number, min: number, max: number): number {
  const raw = localStorage.getItem(key);
  if (raw === null) return fallback;
  const n = parseInt(raw, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * The default invite expiry, in hours. Not an integer: 30 minutes is stored as
 * 0.5, which parseInt read back as 0 — so the choice showed in Settings but
 * the Share dialog fell back to 1 hour after a restart.
 */
function loadInviteExpiryHours(): number {
  try {
    const n = Number(localStorage.getItem(STORAGE_KEY_EXPIRY));
    return Number.isFinite(n) && n > 0 ? n : 1;
  } catch {
    return 1;
  }
}

/** Stored spec, the shipped default when nothing is stored, '' when switched off. */
function loadElementMenuShortcut(): string {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ELEMENT_MENU_SHORTCUT);
    if (raw === null) return DEFAULT_ELEMENT_MENU_SHORTCUT;
    return raw && parseShortcut(raw) ? raw : '';
  } catch {
    return DEFAULT_ELEMENT_MENU_SHORTCUT;
  }
}

function loadSmartTypeLists(): SmartTypeLists {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SMARTTYPE);
    return normalizeSmartTypeLists(raw === null ? null : JSON.parse(raw));
  } catch {
    return normalizeSmartTypeLists(null);
  }
}

function loadShortcutOverrides(): Partial<Record<ShortcutCommandId, string>> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SHORTCUTS);
    return raw ? normalizeShortcutOverrides(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

function saveShortcutOverrides(overrides: Partial<Record<ShortcutCommandId, string>>): void {
  try { localStorage.setItem(STORAGE_KEY_SHORTCUTS, JSON.stringify(overrides)); } catch { /* ignore */ }
}

function loadMacros(): Macro[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MACROS);
    return raw ? normalizeMacros(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

function loadExportPresets(): ExportPreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_EXPORT_PRESETS);
    return raw ? normalizeExportPresets(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

function loadString(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function loadBool(key: string, fallback: boolean): boolean {
  // Storage that throws (blocked, or a private window) must not take the whole
  // settings store down with it at load — the neighbouring loaders guard too.
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === '1';
  } catch {
    return fallback;
  }
}

function loadEnabledScriptFormats(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_FORMATS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter((x) => typeof x === 'string');
    }
  } catch { /* ignore */ }
  return [];
}

function loadDefaultScriptFormat(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY_DEFAULT_FORMAT) || null;
  } catch { /* ignore */ }
  return null;
}

// Same fallback as getCollabWsUrl() in config.ts, so Settings and invite links
// name the server the app actually connects to.
const DEFAULT_COLLAB_URL = import.meta.env.VITE_COLLAB_WS_URL || 'wss://collab.open-draft.com';

function loadAuth(): CollabAuth {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_AUTH);
    if (raw) return JSON.parse(raw) as CollabAuth;
  } catch { /* ignore */ }
  return { accessToken: null, refreshToken: null, user: null };
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  collabServerUrl: localStorage.getItem(STORAGE_KEY_URL) || DEFAULT_COLLAB_URL,
  setCollabServerUrl: (url) => {
    localStorage.setItem(STORAGE_KEY_URL, url);
    set({ collabServerUrl: url });
  },


  collabAuth: loadAuth(),
  setCollabAuth: (auth) => {
    localStorage.setItem(STORAGE_KEY_AUTH, JSON.stringify(auth));
    // A fresh token from login/refresh is implicitly verified — the server
    // just issued it. Avoids a flicker where AuthIndicator briefly shows
    // "Local only" right after sign-in while we wait for /auth/me.
    set({ collabAuth: auth, authVerified: Boolean(auth.accessToken && auth.user) });
  },
  clearCollabAuth: (opts) => {
    if (opts?.deliberate) clearSignedOutAccount();
    else recordSignedOutAccount(get().collabAuth.user?.email);
    localStorage.removeItem(STORAGE_KEY_AUTH);
    set({
      collabAuth: { accessToken: null, refreshToken: null, user: null },
      authVerified: false,
    });
  },

  authVerified: false,
  setAuthVerified: (verified) => set({ authVerified: verified }),

  defaultInviteExpiry: loadInviteExpiryHours(),
  setDefaultInviteExpiry: (hours) => {
    localStorage.setItem(STORAGE_KEY_EXPIRY, String(hours));
    set({ defaultInviteExpiry: hours });
  },

  settingsOpen: false,
  setSettingsOpen: (open) => set({ settingsOpen: open }),

  enabledScriptFormats: loadEnabledScriptFormats(),
  setEnabledScriptFormats: (ids) => {
    try { localStorage.setItem(STORAGE_KEY_FORMATS, JSON.stringify(ids)); } catch { /* ignore */ }
    // A default that is no longer on the list is no default at all — drop it
    // rather than leave the picker pointing at a format the writer just
    // switched off.
    const current = get().defaultScriptFormat;
    if (current && !ids.includes(current)) {
      try { localStorage.removeItem(STORAGE_KEY_DEFAULT_FORMAT); } catch { /* ignore */ }
      set({ enabledScriptFormats: ids, defaultScriptFormat: null });
      return;
    }
    set({ enabledScriptFormats: ids });
  },

  defaultScriptFormat: loadDefaultScriptFormat(),
  setDefaultScriptFormat: (id) => {
    try {
      if (id) localStorage.setItem(STORAGE_KEY_DEFAULT_FORMAT, id);
      else localStorage.removeItem(STORAGE_KEY_DEFAULT_FORMAT);
    } catch { /* ignore */ }
    set({ defaultScriptFormat: id });
  },

  formatPreferencesInitialized: localStorage.getItem(STORAGE_KEY_FORMATS_INIT) === '1',
  setFormatPreferencesInitialized: (v) => {
    try { localStorage.setItem(STORAGE_KEY_FORMATS_INIT, v ? '1' : '0'); } catch { /* ignore */ }
    set({ formatPreferencesInitialized: v });
  },

  // ── Automatic backups ────────────────────────────────────────────────
  backupEnabled: loadBool(STORAGE_KEY_BACKUP_ENABLED, false),
  setBackupEnabled: (v) => {
    try { localStorage.setItem(STORAGE_KEY_BACKUP_ENABLED, v ? '1' : '0'); } catch { /* ignore */ }
    set({ backupEnabled: v });
  },

  backupFolder: localStorage.getItem(STORAGE_KEY_BACKUP_FOLDER) || '',
  backupFolderLabel:
    localStorage.getItem(STORAGE_KEY_BACKUP_FOLDER_LABEL) ||
    // Folders chosen before mobile backups existed are desktop paths, which are
    // their own label.
    localStorage.getItem(STORAGE_KEY_BACKUP_FOLDER) || '',
  setBackupFolder: (handle, label) => {
    const shown = label ?? handle;
    try {
      localStorage.setItem(STORAGE_KEY_BACKUP_FOLDER, handle);
      localStorage.setItem(STORAGE_KEY_BACKUP_FOLDER_LABEL, shown);
    } catch { /* ignore */ }
    set({ backupFolder: handle, backupFolderLabel: shown });
  },

  backupIntervalMinutes: loadClampedInt(STORAGE_KEY_BACKUP_INTERVAL, DEFAULT_BACKUP_INTERVAL_MINUTES, 1, 240),
  setBackupIntervalMinutes: (m) => {
    const clamped = Math.min(240, Math.max(1, m));
    try { localStorage.setItem(STORAGE_KEY_BACKUP_INTERVAL, String(clamped)); } catch { /* ignore */ }
    set({ backupIntervalMinutes: clamped });
  },

  backupRetentionCount: loadClampedInt(STORAGE_KEY_BACKUP_RETENTION, DEFAULT_BACKUP_RETENTION, 0, 1000),
  setBackupRetentionCount: (n) => {
    const clamped = Math.min(1000, Math.max(0, n));
    try { localStorage.setItem(STORAGE_KEY_BACKUP_RETENTION, String(clamped)); } catch { /* ignore */ }
    set({ backupRetentionCount: clamped });
  },

  backupIncludeImages: loadBool(STORAGE_KEY_BACKUP_IMAGES, true),
  setBackupIncludeImages: (v) => {
    try { localStorage.setItem(STORAGE_KEY_BACKUP_IMAGES, v ? '1' : '0'); } catch { /* ignore */ }
    set({ backupIncludeImages: v });
  },

  backupUnsavedDocs: loadBool(STORAGE_KEY_BACKUP_UNSAVED, true),
  setBackupUnsavedDocs: (v) => {
    try { localStorage.setItem(STORAGE_KEY_BACKUP_UNSAVED, v ? '1' : '0'); } catch { /* ignore */ }
    set({ backupUnsavedDocs: v });
  },

  // ── Saving ────────────────────────────────────────────────────────────
  autoSaveLibrary: loadBool(STORAGE_KEY_AUTO_SAVE_LIBRARY, true),
  setAutoSaveLibrary: (v) => {
    try { localStorage.setItem(STORAGE_KEY_AUTO_SAVE_LIBRARY, v ? '1' : '0'); } catch { /* ignore */ }
    set({ autoSaveLibrary: v });
  },

  autoSaveFiles: loadBool(STORAGE_KEY_AUTO_SAVE_FILES, false),
  setAutoSaveFiles: (v) => {
    try { localStorage.setItem(STORAGE_KEY_AUTO_SAVE_FILES, v ? '1' : '0'); } catch { /* ignore */ }
    set({ autoSaveFiles: v });
  },

  autoSaveIntervalSeconds: loadClampedInt(
    STORAGE_KEY_AUTO_SAVE_INTERVAL,
    DEFAULT_AUTO_SAVE_INTERVAL_SECONDS,
    MIN_AUTO_SAVE_INTERVAL_SECONDS,
    MAX_AUTO_SAVE_INTERVAL_SECONDS,
  ),
  setAutoSaveIntervalSeconds: (sec) => {
    const clamped = Math.min(MAX_AUTO_SAVE_INTERVAL_SECONDS, Math.max(MIN_AUTO_SAVE_INTERVAL_SECONDS, sec));
    try { localStorage.setItem(STORAGE_KEY_AUTO_SAVE_INTERVAL, String(clamped)); } catch { /* ignore */ }
    set({ autoSaveIntervalSeconds: clamped });
  },

  followUpWeeks: loadClampedInt(STORAGE_KEY_FOLLOW_UP_WEEKS, DEFAULT_FOLLOW_UP_WEEKS, 1, MAX_FOLLOW_UP_WEEKS),
  setFollowUpWeeks: (weeks) => {
    const clamped = clampFollowUpWeeks(weeks);
    try { localStorage.setItem(STORAGE_KEY_FOLLOW_UP_WEEKS, String(clamped)); } catch { /* ignore */ }
    set({ followUpWeeks: clamped });
  },

  defaultProjectFolder: loadString(STORAGE_KEY_DEFAULT_PROJECT_FOLDER, ''),
  setDefaultProjectFolder: (path) => {
    try { localStorage.setItem(STORAGE_KEY_DEFAULT_PROJECT_FOLDER, path); } catch { /* ignore */ }
    set({ defaultProjectFolder: path });
  },

  defaultFileFormat: loadString(STORAGE_KEY_DEFAULT_FILE_FORMAT, 'odraft'),
  setDefaultFileFormat: (format) => {
    try { localStorage.setItem(STORAGE_KEY_DEFAULT_FILE_FORMAT, format); } catch { /* ignore */ }
    set({ defaultFileFormat: format });
  },

  elementMenuOnEnter: loadBool(STORAGE_KEY_ELEMENT_MENU_ON_ENTER, true),
  setElementMenuOnEnter: (v) => {
    try { localStorage.setItem(STORAGE_KEY_ELEMENT_MENU_ON_ENTER, v ? '1' : '0'); } catch { /* ignore */ }
    set({ elementMenuOnEnter: v });
  },

  smartPunctuation: loadBool(STORAGE_KEY_SMART_PUNCTUATION, false),
  setSmartPunctuation: (v) => {
    try { localStorage.setItem(STORAGE_KEY_SMART_PUNCTUATION, v ? '1' : '0'); } catch { /* ignore */ }
    set({ smartPunctuation: v });
  },

  autoMergeEdits: loadBool(STORAGE_KEY_AUTO_MERGE_EDITS, true),
  setAutoMergeEdits: (v) => {
    try { localStorage.setItem(STORAGE_KEY_AUTO_MERGE_EDITS, v ? '1' : '0'); } catch { /* ignore */ }
    set({ autoMergeEdits: v });
  },

  printViaPdf: loadBool(STORAGE_KEY_PRINT_VIA_PDF, true),
  setPrintViaPdf: (v) => {
    try { localStorage.setItem(STORAGE_KEY_PRINT_VIA_PDF, v ? '1' : '0'); } catch { /* ignore */ }
    set({ printViaPdf: v });
  },

  pdfTextColors: loadBool(STORAGE_KEY_PDF_TEXT_COLORS, true),
  setPdfTextColors: (v) => {
    try { localStorage.setItem(STORAGE_KEY_PDF_TEXT_COLORS, v ? '1' : '0'); } catch { /* ignore */ }
    set({ pdfTextColors: v });
  },

  pdfStructureBands: (() => {
    try {
      const v = localStorage.getItem(STORAGE_KEY_PDF_STRUCTURE_BANDS);
      return v === '1' ? true : v === '0' ? false : null;
    } catch { return null; }
  })(),
  setPdfStructureBands: (v) => {
    try { localStorage.setItem(STORAGE_KEY_PDF_STRUCTURE_BANDS, v ? '1' : '0'); } catch { /* ignore */ }
    set({ pdfStructureBands: v });
  },

  docxExactHighlights: loadBool(STORAGE_KEY_DOCX_EXACT_HIGHLIGHTS, false),
  setDocxExactHighlights: (v) => {
    try { localStorage.setItem(STORAGE_KEY_DOCX_EXACT_HIGHLIGHTS, v ? '1' : '0'); } catch { /* ignore */ }
    set({ docxExactHighlights: v });
  },

  elementMenuShortcut: loadElementMenuShortcut(),
  setElementMenuShortcut: (spec) => {
    // '' is a real value here — it means "no shortcut" — so it is stored rather
    // than removed, or the default would come back on the next launch.
    const clean = spec && parseShortcut(spec) ? spec : '';
    try { localStorage.setItem(STORAGE_KEY_ELEMENT_MENU_SHORTCUT, clean); } catch { /* ignore */ }
    set({ elementMenuShortcut: clean });
  },

  smartTypeLists: loadSmartTypeLists(),
  setSmartTypeLists: (lists) => {
    const clean = normalizeSmartTypeLists(lists);
    // Persist before changing the editor's vocabulary. The settings form keeps
    // its draft and shows an error if the device cannot save the lists.
    localStorage.setItem(STORAGE_KEY_SMARTTYPE, JSON.stringify(clean));
    set({ smartTypeLists: clean });
  },

  shortcutOverrides: loadShortcutOverrides(),
  setCommandShortcut: (id, spec) => {
    const clean = normalizeShortcutOverrides({ ...get().shortcutOverrides, [id]: spec });
    saveShortcutOverrides(clean);
    set({ shortcutOverrides: clean });
  },
  setShortcutOverrides: (overrides) => {
    const clean = normalizeShortcutOverrides(overrides);
    saveShortcutOverrides(clean);
    set({ shortcutOverrides: clean });
  },
  resetShortcuts: () => {
    saveShortcutOverrides({});
    set({ shortcutOverrides: {} });
  },
  macros: loadMacros(),
  setMacros: (macros) => {
    const clean = normalizeMacros(macros);
    try { localStorage.setItem(STORAGE_KEY_MACROS, JSON.stringify(clean)); } catch { /* ignore */ }
    set({ macros: clean });
  },

  exportPresets: loadExportPresets(),
  setExportPresets: (presets) => {
    const clean = normalizeExportPresets(presets);
    try { localStorage.setItem(STORAGE_KEY_EXPORT_PRESETS, JSON.stringify(clean)); } catch { /* ignore */ }
    set({ exportPresets: clean });
  },
}));

/**
 * Keep every tab and window on the same session. Each one reads the auth
 * pair from localStorage once, at load; refresh tokens are single-use, so a
 * tab still holding the pair another tab has since rotated would be refused
 * on its next refresh and sign the user out everywhere. The `storage` event
 * fires in every *other* same-origin document when one of them writes the
 * key, so a refresh, sign-in or sign-out in one tab reaches all of them.
 * (A null key means localStorage was cleared outright.)
 */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== null && e.key !== STORAGE_KEY_AUTH) return;
    try {
      const auth = loadAuth();
      useSettingsStore.setState({
        collabAuth: auth,
        authVerified: Boolean(auth.accessToken && auth.user),
      });
    } catch (err) {
      console.error('[settings] could not sync the session from another tab:', err);
    }
  });
}

/** The spec bound to an app command now; '' when the writer turned it off. */
export function commandShortcut(id: ShortcutCommandId): string {
  return shortcutForCommand(id, useSettingsStore.getState().shortcutOverrides);
}

/** commandShortcut, re-rendering when the writer remaps it. */
export function useCommandShortcut(id: ShortcutCommandId): string {
  return useSettingsStore((s) => shortcutForCommand(id, s.shortcutOverrides));
}
