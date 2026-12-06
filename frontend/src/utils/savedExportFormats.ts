/**
 * The formats a project's saved scripts export to. Kept apart from the
 * exporters (utils/savedScriptExport) so the settings that name them do not
 * load the PDF and Final Draft writers at startup.
 */
export type SavedExportFormat = 'pdf' | 'fdx' | 'odraft';

export const SAVED_EXPORT_FORMATS: SavedExportFormat[] = ['pdf', 'fdx', 'odraft'];
export const SAVED_EXPORT_EXTENSIONS: Record<SavedExportFormat, string> = { pdf: 'pdf', fdx: 'fdx', odraft: 'odraft' };
/** Format names, as the apps that read them call them. */
// i18n-ignore: format and brand names
export const SAVED_EXPORT_LABELS: Record<SavedExportFormat, string> = { pdf: 'PDF', fdx: 'Final Draft', odraft: 'OpenDraft' };
