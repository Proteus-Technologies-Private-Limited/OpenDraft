/** The self-tape page limit under the scene list, in the Sides dialog and the web Sides tool. Only warns: export and print stay available. */
import React, { useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { formatEighths } from '../utils/scriptReports';
import type { TimingOptions } from '../utils/scriptTiming';
import { SELF_TAPE_LIMITS, overSelfTapeLimit, sidesEighths, type SelfTapeRound } from '../utils/selfTapeLimits';

interface Props {
  doc: JSONContent;
  /** The ticked scenes, by position. */
  scenes: ReadonlySet<number>;
  timing: TimingOptions;
  rowClass: string;
  helpClass: string;
}

const ROUNDS: SelfTapeRound[] = ['first', 'firstLowBudget', 'later'];

const SelfTapeLimitCheck: React.FC<Props> = ({ doc, scenes, timing, rowClass, helpClass }) => {
  const { t } = useTranslation('tools');
  const [round, setRound] = useState<SelfTapeRound | ''>('');
  const eighths = useMemo(() => (round ? sidesEighths(doc, scenes, timing) : 0), [doc, round, scenes, timing]);
  const over = round !== '' && overSelfTapeLimit(eighths, round);

  return (
    <>
      <label className={rowClass}>
        <span>{t('sides.selfTape.label')}</span>
        <select value={round} onChange={(e) => setRound(e.target.value as SelfTapeRound | '')}>
          <option value="">{t('sides.selfTape.off')}</option>
          {ROUNDS.map((r) => <option key={r} value={r}>{t(`sides.selfTape.${r}`, { limit: SELF_TAPE_LIMITS[r] })}</option>)}
        </select>
      </label>
      <div role="status">
        {round && eighths > 0 && (
          <p className={over ? 'self-tape-over' : helpClass}>
            {/* Isolated, so "8 3/8" keeps its order in a right-to-left sentence. */}
            {t(over ? 'sides.selfTape.over' : 'sides.selfTape.within', {
              pages: `\u2066${formatEighths(eighths)}\u2069`, limit: SELF_TAPE_LIMITS[round],
            })}
          </p>
        )}
      </div>
      {round && <p className={helpClass}>{t('sides.selfTape.help')}</p>}
    </>
  );
};

export default SelfTapeLimitCheck;
