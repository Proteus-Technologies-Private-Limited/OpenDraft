/**
 * QuotaExceededDialog — shown when the backend returns 402 quota_exceeded:
 * too many cloud files, not enough cloud storage, or an upload over the size
 * limit. A plugin may register an upgrade handler through the plugin
 * registry; when one is present the dialog offers it.
 */

import React from 'react';
import { ModalOverlay } from './ModalOverlay';
import { Trans, useTranslation } from 'react-i18next';
import type { QuotaErrorDetail } from '../services/api';
import { pluginRegistry } from '../plugins/registry';

interface QuotaExceededDialogProps {
  detail: QuotaErrorDetail;
  onClose: () => void;
}

const QuotaExceededDialog: React.FC<QuotaExceededDialogProps> = ({ detail, onClose }) => {
  const { t } = useTranslation(['dialogs', 'common', 'settings']);
  // Shown only when a plugin has registered an upgrade handler.
  const upgradeHandler = pluginRegistry.getUpgradeHandler();

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box"
        style={{ maxWidth: 420 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-header">{t('settings:cloudUsage.limitReached')}</div>
        <div className="dialog-body">
          <p style={{ margin: '0 0 12px' }}>
            {detail.kind === 'reader_copies_script' || detail.kind === 'reader_copies'
              ? t(detail.kind === 'reader_copies_script' ? 'readerCopies.limitScript' : 'readerCopies.limitAccount', { count: detail.current })
              : detail.message}
          </p>
          {(!detail.kind || detail.kind === 'files') && (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--fd-text-muted)' }}>
              <Trans
                ns="dialogs"
                i18nKey="quota.usage"
                values={{ current: detail.current, limit: detail.limit, plan: detail.plan_label || detail.current_plan }}
                components={{ strong: <strong /> }}
              />
            </p>
          )}
        </div>
        <div className="dialog-footer">
          <div style={{ flex: 1 }} />
          <button className="dialog-btn" onClick={onClose}>{t('common:close')}</button>
          {upgradeHandler && (
            <button
              className="dialog-btn dialog-btn-primary"
              onClick={() => { upgradeHandler(); onClose(); }}
            >
              {t('quota.upgrade')}
            </button>
          )}
        </div>
      </div>
    </ModalOverlay>
  );
};

export default QuotaExceededDialog;
