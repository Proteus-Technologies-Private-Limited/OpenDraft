/**
 * The split screen's Research pane: one of the project's files — a PDF, an
 * image, a saved web page, notes — open beside the script while writing.
 */
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaFolderOpen, FaTimes } from 'react-icons/fa';
import { useEditorStore } from '../stores/editorStore';
import { useAssetStore } from '../stores/assetStore';
import { useProjectStore } from '../stores/projectStore';
import { api } from '../services/api';
import { AssetPreview } from './AssetViewer';
import Select from './Select';

const ResearchPane: React.FC<{ onRequestClose: () => void }> = ({ onRequestClose }) => {
  const { t } = useTranslation(['story', 'tools', 'common']);
  const projectId = useProjectStore((s) => s.currentProject?.id ?? null);
  const assets = useAssetStore((s) => s.assets);
  const setAssets = useAssetStore((s) => s.setAssets);
  const setAssetManagerOpen = useAssetStore((s) => s.setAssetManagerOpen);
  const assetId = useEditorStore((s) => s.researchAssetId);
  const openResearch = useEditorStore((s) => s.openResearch);
  // The project whose files were listed, or failed to be. A failure stays in
  // this pane: the asset list other parts of the app read is left as it was.
  const [listed, setListed] = useState<{ projectId: string; ok: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const ready = !!projectId && listed?.projectId === projectId;
  const failed = ready && !listed.ok;

  useEffect(() => {
    if (!projectId) return;
    let live = true;
    api.listAssets(projectId)
      .then((list) => { if (live) { setAssets(list); setListed({ projectId, ok: true }); } })
      .catch((err) => {
        console.error('[research] could not list assets', err);
        if (live) setListed({ projectId, ok: false });
      });
    return () => { live = false; };
  }, [projectId, setAssets, attempt]);

  const asset = assets.find((a) => a.id === assetId) ?? null;
  const sorted = [...assets].sort((a, b) => a.original_name.localeCompare(b.original_name));

  let body: React.ReactNode;
  if (!projectId) body = <p className="research-pane-empty">{t('splitScreen.researchNoProject')}</p>;
  else if (failed) {
    body = (
      <div className="research-pane-empty">
        <p>{t('splitScreen.researchLoadFailed')}</p>
        <button type="button" className="dialog-btn" onClick={() => setAttempt((n) => n + 1)}>{t('common:retry')}</button>
      </div>
    );
  } else if (!ready) body = null;
  else if (assets.length === 0) body = <p className="research-pane-empty">{t('splitScreen.researchNoFiles')}</p>;
  else if (!asset) body = <p className="research-pane-empty">{t('splitScreen.researchPick')}</p>;
  else body = <AssetPreview asset={asset} projectId={projectId} />;

  return (
    <div className="page-preview-pane research-pane">
      <div className="page-preview-header research-pane-header">
        <span className="page-preview-title">{t('splitScreen.research')}</span>
        {ready && !failed && assets.length > 0 && (
          <Select
            className="research-pane-select"
            value={asset?.id ?? ''}
            aria-label={t('splitScreen.researchFile')}
            onChange={(e) => openResearch(e.target.value || null)}
          >
            <option value="">{t('splitScreen.researchChoose')}</option>
            {sorted.map((a) => <option key={a.id} value={a.id}>{a.original_name}</option>)}
          </Select>
        )}
        {projectId && (
          <button
            className="panel-close-btn"
            onClick={() => setAssetManagerOpen(true)}
            title={t('tools:assets.title')}
            aria-label={t('tools:assets.title')}
          >
            <FaFolderOpen />
          </button>
        )}
        <button
          className="panel-close-btn"
          onClick={onRequestClose}
          title={t('splitScreen.closeResearch')}
          aria-label={t('splitScreen.closeResearch')}
        >
          <FaTimes />
        </button>
      </div>
      <div className="research-pane-body">{body}</div>
    </div>
  );
};

export default ResearchPane;
