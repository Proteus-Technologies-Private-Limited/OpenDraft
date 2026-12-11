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
  const { t } = useTranslation(['story', 'tools']);
  const projectId = useProjectStore((s) => s.currentProject?.id ?? null);
  const assets = useAssetStore((s) => s.assets);
  const setAssets = useAssetStore((s) => s.setAssets);
  const setAssetManagerOpen = useAssetStore((s) => s.setAssetManagerOpen);
  const assetId = useEditorStore((s) => s.researchAssetId);
  const openResearch = useEditorStore((s) => s.openResearch);
  const [failedFor, setFailedFor] = useState<string | null>(null);
  // Until the files are listed some other way, e.g. by the Asset Manager.
  const failed = !!projectId && failedFor === projectId && assets.length === 0;

  useEffect(() => {
    if (!projectId) return;
    let live = true;
    api.listAssets(projectId)
      .then((list) => { if (live) { setAssets(list); setFailedFor(null); } })
      .catch((err) => {
        console.error('[research] could not list assets', err);
        if (live) { setAssets([]); setFailedFor(projectId); }
      });
    return () => { live = false; };
  }, [projectId, setAssets]);

  const asset = assets.find((a) => a.id === assetId) ?? null;
  const sorted = [...assets].sort((a, b) => a.original_name.localeCompare(b.original_name));

  let body: React.ReactNode;
  if (!projectId) body = <p className="research-pane-empty">{t('splitScreen.researchNoProject')}</p>;
  else if (failed) body = <p className="research-pane-empty">{t('splitScreen.researchLoadFailed')}</p>;
  else if (assets.length === 0) body = <p className="research-pane-empty">{t('splitScreen.researchNoFiles')}</p>;
  else if (!asset) body = <p className="research-pane-empty">{t('splitScreen.researchPick')}</p>;
  else body = <AssetPreview asset={asset} projectId={projectId} />;

  return (
    <div className="page-preview-pane research-pane">
      <div className="page-preview-header research-pane-header">
        <span className="page-preview-title">{t('splitScreen.research')}</span>
        {projectId && assets.length > 0 && (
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
