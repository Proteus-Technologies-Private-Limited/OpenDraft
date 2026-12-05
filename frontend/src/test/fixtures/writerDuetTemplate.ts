/**
 * A WriterDuet template (.wdt) shaped like a real export, with nothing
 * personal in it: invented keys, user ids and values.
 *
 * What a real one holds and this keeps: `extras` with the account's key; a
 * main branch `-` whose log is one snapshot (`a: 's'`) of the template state
 * (`formatting`, `settings`, and `data` with one empty Slugline); a second,
 * "Auto-Save" branch; the pre-v4 `columns` beside `postv4`; caps written as 2
 * (WriterDuet's own defaults) or true; custom types that were removed and still
 * point at each other; and the built-in Image and Outline types, which carry a
 * `typeId`.
 */
import JSZip from 'jszip';

const REMOVED_A = '-AAAA0removedTypeOne';
const REMOVED_B = '-AAAA0removedTypeTwo';
const LOCATION = '-AAAA0keptLocationTy';
const INSERT = '-AAAA0keptInsertType';

export const WRITERDUET_TEMPLATE_KEYS = { REMOVED_A, REMOVED_B, LOCATION, INSERT };

const formatting = {
  alignment: { types: { [LOCATION]: 'left', Act: 'center', EndAct: 'center', Transition: 'right' } },
  already_set_defaults: true,
  columns: { column: { 0: { types: { Action: { left: 0, right: 0 } } } } },
  contd_text: "(CONT'D)",
  custom_line_types: {
    list: {
      [REMOVED_A]: { behaves_like: 'EditDialogName', custom_type: true, enter: 'Action', name: 'Old Type', removed: true, tab: REMOVED_B },
      [REMOVED_B]: { behaves_like: 'Action', custom_type: true, enter: REMOVED_A, name: 'Old Type', removed: true },
      [LOCATION]: { behaves_like: 'Action', custom_type: true, enter: 'Action', name: 'Location', shiftEnter: 'EditDialogName', tab: 'EditDialogName' },
      [INSERT]: { behaves_like: 'Action', custom_type: true, enter: REMOVED_A, name: 'Insert', tab: 'Image' },
      Image: { behaves_like: 'Action', custom_type: true, enter: 'Action', name: 'Image', tab: 'Action', typeId: 'Image' },
      Outline: { behaves_like: 'Note', custom_type: true, enter: 'Outline', name: 'Outline', tab: 'Action', typeId: 'Outline' },
    },
  },
  lines_before: { types: { Slugline: 2, Action: 1, EditDialogName: 1, EditDialogContent: 0, [LOCATION]: 1 } },
  margins: {
    pages: { pageMargins: { bottom: 96, left: 144, right: 96, top: 96, lastConversion: 1 } },
    sceneNums: { left: 72, right: 108 },
  },
  more_text: '(MORE)',
  postv4: {
    lastConversion: 1,
    margins: {
      columns: {
        column: {
          0: {
            types: {
              [REMOVED_A]: { left: 192, right: 24, width: 'auto' },
              [LOCATION]: { left: 0, right: 0, width: 'auto' },
              [INSERT]: { left: 48, right: 48, width: 'auto' },
              Act: { left: -48, right: 0 },
              EditDialogContent: { left: 96, right: 149.76, width: 'auto' },
              EditDialogName: { left: 192, right: 24, width: 'auto' },
              EditDialogParen: { left: 144, right: 187.2, width: 'auto' },
            },
          },
        },
      },
    },
  },
  types: {
    [REMOVED_A]: { caps: 2, color: '#fcf9f9', default_column: 0, highlightColor: '#2b2a2a', opacity: 1, page_break: false },
    [LOCATION]: { caps: true, color: '#fffcfc', default_column: 0, highlightColor: '#161616', italic: true, opacity: 1 },
    [INSERT]: { caps: 2, default_column: 0, opacity: 1 },
    Act: { caps: 2, default_column: 0, page_break: 2, underline: 2 },
    Action: { default_column: 0 },
    EditDialogName: { caps: 2, default_column: 0 },
    Image: { color: '#000000', default_column: 0, opacity: 1 },
    Note: { color: '#007f00', default_column: 0 },
    Slugline: { bold: true, caps: 2, color: '#f9f7f7', default_column: 0, highlightColor: '#003163' },
  },
};

/** The template's `script.json`, as WriterDuet writes it. */
export function writerDuetTemplateJson(): unknown {
  const state = { formatting, settings: { pageSize: 'letter' }, data: { b0001: { type: 'Slugline' } } };
  return {
    extras: { version: { major: 4 }, user_key: 'u-0000-test', users: {}, wd_admin: null },
    b: {
      '-': {
        h: { '-': { z: 0, a: 's', u: 'u-0000-test', l: '', v: JSON.stringify(state), t: 1700000000000 } },
        users: {},
        history: {},
        details: { name: 'Main' },
      },
      '-AAAA0autoSaveBranch': {
        h: {},
        users: {},
        history: {},
        details: { parents: { '-': { primary: true } }, visible: true, private: false, name: 'Auto-Save', is_live: false },
      },
    },
    f: { branch_details: {} },
  };
}

/** The template as the .wdt file WriterDuet saves. */
export async function writerDuetTemplate(): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file('script.json', JSON.stringify(writerDuetTemplateJson()));
  return zip.generateAsync({ type: 'arraybuffer' });
}
