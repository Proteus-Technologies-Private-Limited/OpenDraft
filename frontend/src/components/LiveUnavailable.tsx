/** What opens in place of a dialog whose content is the script owner's alone while the script is edited in a live session. */
import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';

const LiveUnavailable: React.FC<{ title: string; reason: string; onClose: () => void }> = ({ title, reason, onClose }) => {
  const { t } = useTranslation('common');
  const id = useId();
  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-reason`}
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
        <div className="dialog-header" id={`${id}-title`}>{title}</div>
        <div className="dialog-body"><p id={`${id}-reason`}>{reason}</p></div>
        <div className="dialog-actions">
          <button type="button" className="dialog-primary" onClick={onClose}>{t('close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default LiveUnavailable;
