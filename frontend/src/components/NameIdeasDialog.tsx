/**
 * Tools → Character Name Ideas…: names to choose from, drawn from the common
 * first names and surnames of official statistics (utils/nameIdeas,
 * data/names), filtered by gender, country and first letters. A name goes
 * into the script at the cursor (in capitals on a character cue), or is
 * copied.
 */
import React, { useEffect, useMemo, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { showToast } from './Toast';
import { insertAtCursor } from './insertAtCursor';
import { getLanguage } from '../i18n';
import { ARAB_WORLD, loadNameLists, nameCountries, nameIdeas, seededRandom, type NameIdea, type NameLists } from '../utils/nameIdeas';

interface Props {
  editor: Editor | null;
  onClose: () => void;
}

const IDEAS = 12;

/** A country's name in the interface language, or its code where the browser cannot name it. */
function countryNamer(arabWorld: string): (code: string) => string {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([getLanguage()], { type: 'region' });
  } catch {
    // No region names in this browser: codes are shown instead.
  }
  return (code) => {
    if (code === ARAB_WORLD) return arabWorld;
    try {
      return names?.of(code) ?? code;
    } catch {
      return code;
    }
  };
}

const NameIdeasDialog: React.FC<Props> = ({ editor, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const [lists, setLists] = useState<NameLists | null>(null);
  const [failed, setFailed] = useState(false);
  const [sex, setSex] = useState<'F' | 'M' | null>(null);
  const [country, setCountry] = useState<string | null>(null);
  const [startsWith, setStartsWith] = useState('');
  const [withSurname, setWithSurname] = useState(true);
  // A new seed is a new set of ideas: More Ideas changes it.
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 2 ** 31));

  useEffect(() => {
    loadNameLists().then(setLists).catch((err) => {
      console.error('[name ideas] could not load the name lists', err);
      setFailed(true);
    });
  }, []);

  const arabWorld = t('nameIdeas.arabWorld');
  const countryOptions = useMemo(() => {
    if (!lists) return [];
    const name = countryNamer(arabWorld);
    return nameCountries(lists.first).map((code) => [code, name(code)] as const).sort((a, b) => a[1].localeCompare(b[1]));
  }, [lists, arabWorld]);
  const ideas = useMemo(
    () => (lists ? nameIdeas(lists, { sex, country, startsWith }, IDEAS, withSurname, seededRandom(seed)) : []),
    [lists, sex, country, startsWith, withSurname, seed],
  );

  const full = (idea: NameIdea) => [idea.first, idea.surname].filter(Boolean).join(' ');
  const insert = (idea: NameIdea) => {
    if (!editor) return;
    const onCue = editor.state.selection.$from.parent.type.name === 'character';
    const text = onCue ? full(idea).toUpperCase() : full(idea);
    if (insertAtCursor(editor, text)) {
      onClose();
      editor.commands.focus();
    }
  };
  const copy = async (idea: NameIdea) => {
    try {
      await navigator.clipboard.writeText(full(idea));
      showToast(t('nameIdeas.copied', { name: full(idea) }), 'success');
    } catch {
      showToast(t('nameIdeas.copyFailed'), 'error');
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box name-ideas-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="name-ideas-title">
        <div className="dialog-header" id="name-ideas-title">{t('nameIdeas.title')}</div>
        <div className="dialog-body name-ideas-body">
          <div className="name-ideas-filters">
            <label>
              {t('nameIdeas.gender')}
              <Select value={sex ?? ''} onChange={(e) => setSex((e.target.value || null) as 'F' | 'M' | null)}>
                <option value="">{t('nameIdeas.any')}</option>
                <option value="F">{t('nameIdeas.female')}</option>
                <option value="M">{t('nameIdeas.male')}</option>
              </Select>
            </label>
            <label>
              {t('nameIdeas.country')}
              <Select value={country ?? ''} onChange={(e) => setCountry(e.target.value || null)}>
                <option value="">{t('nameIdeas.anyCountry')}</option>
                {countryOptions.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
              </Select>
            </label>
            <label>
              {t('nameIdeas.startsWith')}
              <input type="text" className="dialog-input" value={startsWith} maxLength={8} size={6} onChange={(e) => setStartsWith(e.target.value)} />
            </label>
            <label className="name-ideas-check">
              <input type="checkbox" checked={withSurname} onChange={(e) => setWithSurname(e.target.checked)} />
              {t('nameIdeas.withSurname')}
            </label>
          </div>
          {failed ? (
            <p className="name-ideas-note">{t('nameIdeas.loadFailed')}</p>
          ) : !lists ? (
            <p className="name-ideas-note">{t('nameIdeas.loading')}</p>
          ) : ideas.length === 0 ? (
            <p className="name-ideas-note">{t('nameIdeas.none')}</p>
          ) : (
            <ul className="name-ideas-list">
              {ideas.map((idea) => (
                <li key={`${idea.first} ${idea.surname}`}>
                  <span className="name-ideas-name">{full(idea)}</span>
                  <button type="button" onClick={() => insert(idea)}>{t('nameIdeas.insert')}</button>
                  <button type="button" onClick={() => { void copy(idea); }}>{t('nameIdeas.copy')}</button>
                </li>
              ))}
            </ul>
          )}
          {lists && (
            <p className="name-ideas-source">{t('nameIdeas.source', { count: countryOptions.filter(([code]) => code !== ARAB_WORLD).length })}</p>
          )}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:close')}</button>
          <button className="dialog-primary" onClick={() => setSeed((s) => s + 1)} disabled={!lists}>{t('nameIdeas.more')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default NameIdeasDialog;
