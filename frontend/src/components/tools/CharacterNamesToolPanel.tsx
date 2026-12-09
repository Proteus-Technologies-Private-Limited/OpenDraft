import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaCopy, FaSyncAlt } from 'react-icons/fa';
import { getLanguage } from '../../i18n';
import {
  ARAB_WORLD,
  loadNameLists,
  nameCountries,
  nameIdeas,
  seededRandom,
  type NameIdea,
  type NameLists,
} from '../../utils/nameIdeas';

const IDEAS_COUNT = 18;

function countryNamer(arabWorld: string): (code: string) => string {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([getLanguage()], { type: 'region' });
  } catch { /* fallback to code */ }
  return (code) => {
    if (code === ARAB_WORLD) return arabWorld;
    try {
      return names?.of(code) ?? code;
    } catch {
      return code;
    }
  };
}

const CharacterNamesToolPanel: React.FC = () => {
  const { t } = useTranslation(['tools', 'common']);
  const [lists, setLists] = useState<NameLists | null>(null);
  const [failed, setFailed] = useState(false);
  const [sex, setSex] = useState<'F' | 'M' | null>(null);
  const [country, setCountry] = useState<string | null>(null);
  const [startsWith, setStartsWith] = useState('');
  const [withSurname, setWithSurname] = useState(true);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 2 ** 31));
  const [copiedName, setCopiedName] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);

  useEffect(() => {
    loadNameLists().then(setLists).catch((err) => {
      console.error('[name ideas] could not load the name lists', err);
      setFailed(true);
    });
  }, []);

  const arabWorld = t('tools:nameIdeas.arabWorld');
  const countryOptions = useMemo(() => {
    if (!lists) return [];
    const namer = countryNamer(arabWorld);
    return nameCountries(lists.first)
      .map((code) => [code, namer(code)] as const)
      .sort((a, b) => a[1].localeCompare(b[1]));
  }, [arabWorld, lists]);

  const ideas = useMemo(
    () => (lists ? nameIdeas(lists, { sex, country, startsWith }, IDEAS_COUNT, withSurname, seededRandom(seed)) : []),
    [country, lists, seed, sex, startsWith, withSurname],
  );

  const fullName = (idea: NameIdea) => [idea.first, idea.surname].filter(Boolean).join(' ');

  const handleCopy = async (idea: NameIdea) => {
    const name = fullName(idea);
    try {
      await navigator.clipboard.writeText(name);
      setCopyFailed(false);
      setCopiedName(name);
    } catch {
      setCopiedName(null);
      setCopyFailed(true);
    }
  };

  return (
    <section className="od-tools-panel">
      <div className="od-tools-reports-header">
        <h2>{t('tools:nameIdeas.title')}</h2>
        <button
          type="button"
          className="od-tools-btn-primary"
          disabled={!lists}
          onClick={() => setSeed(Math.floor(Math.random() * 2 ** 31))}
        >
          <FaSyncAlt />
          <span>{t('tools:nameIdeas.more')}</span>
        </button>
      </div>

      <div className="od-tools-name-filters">
        <label className="od-tools-field">
          <span>{t('tools:nameIdeas.gender')}</span>
          <select value={sex ?? ''} onChange={(e) => setSex((e.target.value || null) as 'F' | 'M' | null)}>
            <option value="">{t('tools:nameIdeas.any')}</option>
            <option value="F">{t('tools:nameIdeas.female')}</option>
            <option value="M">{t('tools:nameIdeas.male')}</option>
          </select>
        </label>
        <label className="od-tools-field">
          <span>{t('tools:nameIdeas.country')}</span>
          <select value={country ?? ''} onChange={(e) => setCountry(e.target.value || null)}>
            <option value="">{t('tools:nameIdeas.anyCountry')}</option>
            {countryOptions.map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
        </label>
        <label className="od-tools-field">
          <span>{t('tools:nameIdeas.startsWith')}</span>
          <input
            type="text"
            value={startsWith}
            maxLength={8}
            onChange={(e) => setStartsWith(e.target.value)}
          />
        </label>
        <label className="od-tools-check" style={{ alignSelf: 'flex-end', paddingBottom: 8 }}>
          <input type="checkbox" checked={withSurname} onChange={(e) => setWithSurname(e.target.checked)} />
          <span>{t('tools:nameIdeas.withSurname')}</span>
        </label>
      </div>

      {copiedName && (
        <p className="od-tools-copied-banner">
          {t('tools:nameIdeas.copied', { name: copiedName })}
        </p>
      )}
      {copyFailed && (
        <p className="od-tools-error">{t('tools:nameIdeas.copyFailed')}</p>
      )}

      {failed ? (
        <p className="od-tools-error">{t('tools:nameIdeas.loadFailed')}</p>
      ) : !lists ? (
        <p className="od-tools-muted">{t('tools:nameIdeas.loading')}</p>
      ) : ideas.length === 0 ? (
        <p className="od-tools-muted">{t('tools:nameIdeas.none')}</p>
      ) : (
        <div className="od-tools-names-grid">
          {ideas.map((idea, idx) => {
            const label = fullName(idea);
            return (
              <button
                key={`${idx}-${idea.sex}-${label}`}
                type="button"
                className="od-tools-name-card"
                onClick={() => void handleCopy(idea)}
              >
                <span>{label}</span>
                <FaCopy className="od-tools-copy-icon" />
              </button>
            );
          })}
        </div>
      )}

      <p className="od-tools-muted" style={{ marginTop: 16 }}>
        {t('tools:nameIdeas.source', { count: countryOptions.length || 134 })}
      </p>
    </section>
  );
};

export default CharacterNamesToolPanel;
