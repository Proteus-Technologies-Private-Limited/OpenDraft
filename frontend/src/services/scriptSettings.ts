/**
 * Settings that belong to the open script, listed on the Settings page beside
 * the app's own. Each is a dialog of the editor: choosing one goes back to the
 * script and runs the menu command that opens it (MenuBar reads `take`).
 */
const KEY = 'opendraft:openScriptSetting';

/** The menu command and its name, in the order they are listed. */
export const SCRIPT_SETTINGS = [
  { command: 'format.fonts', label: 'menu:format.fonts' },
  { command: 'format.formattingTemplate', label: 'settings:script.template' },
  { command: 'file.pageSetup', label: 'menu:file.pageSetup' },
  { command: 'format.lineSpacing', label: 'menu:format.lineSpacing' },
  { command: 'format.titlePage', label: 'menu:format.titlePage' },
  { command: 'format.moresContinueds', label: 'menu:format.moresContinueds' },
  { command: 'format.headerFooter', label: 'menu:format.headerFooter' },
  { command: 'format.footnotesEndnotes', label: 'menu:format.footnotesEndnotes' },
  { command: 'format.genrePacing', label: 'menu:format.genrePacing' },
  { command: 'tools.revisionSettings', label: 'menu:tools.revisionSettings' },
  { command: 'tools.elementNumbering', label: 'menu:tools.elementNumbering' },
  { command: 'edit.grammarSpellingSettings', label: 'menu:edit.grammarSpellingSettings' },
] as const;

export function requestScriptSetting(command: string): void {
  try { sessionStorage.setItem(KEY, command); } catch (err) { console.warn('[settings] could not ask for a script setting', err); }
}

/** The command asked for, once. */
export function takeScriptSetting(): string | null {
  try {
    const command = sessionStorage.getItem(KEY);
    if (command) sessionStorage.removeItem(KEY);
    return SCRIPT_SETTINGS.some((item) => item.command === command) ? command : null;
  } catch (err) {
    console.warn('[settings] could not read the script setting asked for', err);
    return null;
  }
}
