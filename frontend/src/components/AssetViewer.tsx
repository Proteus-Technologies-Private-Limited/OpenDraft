import React from 'react';
import { ModalOverlay } from './ModalOverlay';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '../i18n/format';
import type { Asset } from '../stores/assetStore';
import { loadAssetUrl } from '../utils/assetUrl';

interface AssetViewerProps {
  asset: Asset;
  projectId: string;
  onClose: () => void;
}

/** Show an asset inline: the body of the Asset Viewer and the Research pane. */
export const AssetPreview: React.FC<{ asset: Asset; projectId: string }> = ({ asset, projectId }) => {
  const { t } = useTranslation('tools');
  const src = useAssetSrc(projectId, asset);
  if (!src.url) return <p className="asset-viewer-status">{t(src.failed ? 'assetViewer.fileFailed' : 'assetViewer.loading')}</p>;
  return <AssetContent asset={asset} assetUrl={src.url} />;
};

/** The element that shows an asset of this type from a URL the page can load. */
export const AssetContent: React.FC<{ asset: Asset; assetUrl: string }> = ({ asset, assetUrl }) => {
  const { t } = useTranslation('tools');
  const mime = asset.mime_type;
  if (mime.startsWith('image/')) {
    return <img src={assetUrl} alt={asset.original_name} className="asset-viewer-image" />;
  }
  if (mime === 'application/pdf') {
    return <embed src={inlineUrl(assetUrl)} type="application/pdf" className="asset-viewer-iframe" title={asset.original_name} />;
  }
  if (mime === 'text/html') {
    // A saved web page. An empty sandbox runs none of its scripts and gives it
    // no access to the app.
    return <iframe src={inlineUrl(assetUrl)} sandbox="" className="asset-viewer-iframe" title={asset.original_name} />;
  }
  if (mime.startsWith('audio/')) {
    return (
      <audio key={assetUrl} controls className="asset-viewer-audio">
        <source src={assetUrl} type={mime} />
        {t('assetViewer.noAudio')}
      </audio>
    );
  }
  if (mime.startsWith('video/')) {
    return (
      <video key={assetUrl} controls className="asset-viewer-video">
        <source src={assetUrl} type={mime} />
        {t('assetViewer.noVideo')}
      </video>
    );
  }
  if (mime.startsWith('text/')) {
    return <TextPreview url={assetUrl} />;
  }
  return (
    <div className="asset-viewer-fallback">
      <div className="asset-viewer-icon">&#128196;</div>
      <div className="asset-viewer-filename">{asset.original_name}</div>
      <div className="asset-viewer-meta">
        {mime} &middot; {formatSize(asset.size_bytes)}
      </div>
      <a href={assetUrl} download={asset.original_name} className="asset-viewer-download-link">
        {t('assetViewer.download')}
      </a>
    </div>
  );
};

/** The backend sends files as downloads unless asked; Tauri asset and blob: URLs show inline already. */
function inlineUrl(assetUrl: string): string {
  return /^(asset:|blob:|https?:\/\/asset\.localhost\/)/.test(assetUrl)
    ? assetUrl
    : assetUrl + (assetUrl.includes('?') ? '&' : '?') + 'disposition=inline';
}

function useAssetSrc(projectId: string, asset: Asset): { url: string; failed: boolean } {
  const { id, filename } = asset;
  const key = `${projectId}|${id}|${filename}`;
  const [loaded, setLoaded] = React.useState<{ key: string; url: string; failed: boolean } | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    let revoke: (() => void) | null = null;
    loadAssetUrl(projectId, id, filename).then((got) => {
      if (cancelled) { got?.revoke(); return; }
      revoke = got?.revoke ?? null;
      setLoaded({ key, url: got?.url ?? '', failed: !got });
    }).catch((err) => {
      console.error('[assets] could not load file', err);
      if (!cancelled) setLoaded({ key, url: '', failed: true });
    });
    return () => { cancelled = true; revoke?.(); };
  }, [key, projectId, id, filename]);

  return loaded?.key === key ? loaded : { url: '', failed: false };
}

const AssetViewer: React.FC<AssetViewerProps> = ({ asset, projectId, onClose }) => {
  const { t } = useTranslation('tools');
  return (
    <ModalOverlay dialogLabel={asset.original_name} className="asset-viewer-overlay" onClick={onClose}>
      <div className="asset-viewer" onClick={(e) => e.stopPropagation()}>
        <div className="asset-viewer-header">
          <span className="asset-viewer-title">{asset.original_name}</span>
          <button
            className="asset-viewer-close"
            onClick={onClose}
            aria-label={t('assetViewer.close')}
          >
            &times;
          </button>
        </div>
        <div className="asset-viewer-content">
          <AssetPreview asset={asset} projectId={projectId} />
        </div>
      </div>
    </ModalOverlay>
  );
};

const TextPreview: React.FC<{ url: string }> = ({ url }) => {
  const { t } = useTranslation('tools');
  // null while loading; `failed` when the file could not be read.
  const [text, setText] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    const abort = new AbortController();
    setText(null);
    setFailed(false);
    fetch(url, { signal: abort.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then(setText)
      .catch((err) => {
        if (abort.signal.aborted) return;
        console.error('[assets] could not load text preview', err);
        setFailed(true);
      });
    return () => abort.abort();
  }, [url]);

  return <pre className="asset-viewer-text">{failed ? t('assetViewer.loadFailed') : text ?? t('assetViewer.loading')}</pre>;
};

function formatSize(bytes: number): string {
  const oneDecimal = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
  if (bytes < 1024) return `${formatNumber(bytes)} B`;
  if (bytes < 1024 * 1024) return `${formatNumber(bytes / 1024, oneDecimal)} KB`;
  return `${formatNumber(bytes / (1024 * 1024), oneDecimal)} MB`;
}

export default AssetViewer;
