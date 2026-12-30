/**
 * Whether a field that saves on leaving it (DraftText) has something to save.
 * `started` is the saved text the writer began from and `saved` is the saved
 * text now, which another device or panel may have changed meanwhile. A field
 * the writer left as it was must not put the old text back over that change.
 */
export const hasTypedText = (draft: string, started: string, saved: string): boolean =>
  draft !== started && draft !== saved;
