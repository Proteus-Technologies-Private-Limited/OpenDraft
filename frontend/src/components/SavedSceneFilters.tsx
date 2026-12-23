import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useEditorStore } from '../stores/editorStore';
import { confirmAction } from '../utils/confirmAction';
import { newSavedSceneFilter, sameSceneFilter, type SceneFilter } from '../utils/sceneFilters';

/**
 * The navigator's saved filters: one chip per filter, which applies it, and a
 * way to name the filter that is set now. Shown whenever the script has any,
 * so a collection is one click away without opening the filter panel.
 */
const SavedSceneFilters: React.FC<{
  filter: SceneFilter;
  onApply: (filter: SceneFilter) => void;
  hasActiveFilter: boolean;
  canEdit: boolean;
  filtersOpen: boolean;
}> = ({ filter, onApply, hasActiveFilter, canEdit, filtersOpen }) => {
  const { t } = useTranslation(['story', 'common']);
  const saved = useEditorStore((s) => s.savedSceneFilters);
  const setSaved = useEditorStore((s) => s.setSavedSceneFilters);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');

  const current = saved.find((f) => sameSceneFilter(f.filter, filter));
  const canSave = canEdit && filtersOpen && hasActiveFilter && !current;
  if (!saved.length && !canSave) return null;

  const save = () => {
    if (!name.trim()) return;
    setSaved([...saved, newSavedSceneFilter(name, filter)]);
    setNaming(false);
    setName('');
  };

  const remove = async (id: string, label: string) => {
    if (!(await confirmAction(t('navigator.deleteFilterConfirm', { name: label })))) return;
    setSaved(useEditorStore.getState().savedSceneFilters.filter((f) => f.id !== id));
  };

  return (
    <div className="saved-scene-filters" role="group" aria-label={t('navigator.savedFilters')}>
      {saved.map((f) => {
        const active = f === current;
        return (
          <span key={f.id} className={`filter-tag saved-scene-filter${active ? ' active' : ''}`}>
            <button
              type="button"
              className="saved-scene-filter-name"
              aria-pressed={active}
              title={t('navigator.applyFilter', { name: f.name })}
              onClick={() => onApply(f.filter)}
            >
              {f.name}
            </button>
            {canEdit && (
              <button type="button" aria-label={t('navigator.deleteFilter', { name: f.name })} onClick={() => void remove(f.id, f.name)}>
                ×
              </button>
            )}
          </span>
        );
      })}
      {canSave && (naming ? (
        <span className="saved-scene-filter-new">
          <input
            className="scene-filter-input"
            autoFocus
            value={name}
            placeholder={t('navigator.filterName')}
            aria-label={t('navigator.filterName')}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); save(); }
              if (e.key === 'Escape') { e.stopPropagation(); setNaming(false); setName(''); }
            }}
          />
          <button type="button" className="filter-clear-btn" disabled={!name.trim()} onClick={save}>{t('common:save')}</button>
        </span>
      ) : (
        <button type="button" className="filter-clear-btn" onClick={() => setNaming(true)}>{t('navigator.saveFilter')}</button>
      ))}
    </div>
  );
};

export default SavedSceneFilters;
