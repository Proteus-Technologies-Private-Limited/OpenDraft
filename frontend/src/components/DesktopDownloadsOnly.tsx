import type { ReactNode } from 'react';
import { resolveChannel } from '../services/updateCheck';

/**
 * Release-note wording about something only the desktop downloads have, such
 * as the Finder and Explorer script previews. It is hidden in the Mac App
 * Store and mobile apps, where the feature does not exist, and shown
 * everywhere else, the web app included, where people choose what to download.
 * The GitHub release page keeps it (.github/scripts/release-notes.py).
 *
 *   <DesktopDownloadsOnly><li>…</li></DesktopDownloadsOnly>
 */
export default function DesktopDownloadsOnly({ children }: { children: ReactNode }) {
  return <>{['mas', 'ios', 'play', 'apk'].includes(resolveChannel()) ? null : children}</>;
}
