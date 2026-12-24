/** Editing a scene's synopsis where it is shown: the Navigator and the outline beside the script. */
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface Props {
  heading: string;
  synopsis: string;
  /** The edited text, or null when the writer cancelled or changed nothing. */
  onDone: (synopsis: string | null) => void;
}

export default function SynopsisInput({ heading, synopsis, onDone }: Props) {
  const { t } = useTranslation('story');
  const [draft, setDraft] = useState(synopsis);
  // Closing the field blurs it, which must not save a second time.
  const done = useRef(false);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone(save && draft !== synopsis ? draft : null);
  };
  return (
    <>
      <textarea
        className="scene-synopsis-input"
        value={draft}
        autoFocus
        rows={Math.min(8, Math.max(2, draft.split('\n').length + 1))}
        placeholder={t('synopsis.placeholder')}
        aria-label={t('navigator.synopsisFor', { heading })}
        onFocus={(e) => { const end = e.currentTarget.value.length; e.currentTarget.setSelectionRange(end, end); }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          // Keys typed here are the synopsis's, never the app's shortcuts.
          e.stopPropagation();
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            finish(true);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            finish(false);
          }
        }}
      />
      <div className="scene-synopsis-hint">{t('navigator.synopsisEditHint')}</div>
    </>
  );
}
