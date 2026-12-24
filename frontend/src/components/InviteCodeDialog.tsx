import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaExclamationTriangle } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import type { CowriteHost, CowriteInvite } from '../services/cowrite/CowriteHost';
import { formatInviteCode } from '../services/cowrite/inviteCode';
import type { CowriteRole } from '../services/cowrite/protocol';
import { cowriteProblemText, loadCowriteName, saveCowriteName } from '../services/cowrite/words';
import { copyText } from '../utils/copyText';

interface InviteCodeDialogProps {
  scriptTitle: string;
  /** The session under way, or null when the first code is to start one. */
  host: CowriteHost | null;
  onStart: (hostName: string) => Promise<CowriteHost>;
  onClose: () => void;
}

/** Hand out codes for co-writing without accounts (Tools → Collaborate). */
const InviteCodeDialog: React.FC<InviteCodeDialogProps> = ({ scriptTitle, host, onStart, onClose }) => {
  const { t } = useTranslation(['collab', 'common']);
  const [hostName, setHostName] = useState(loadCowriteName);
  const [guestName, setGuestName] = useState('');
  const [role, setRole] = useState<CowriteRole>('editor');
  const [invites, setInvites] = useState<readonly CowriteInvite[]>(host?.invites ?? []);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const guestRef = useRef<HTMLInputElement>(null);
  const firstRef = useRef<HTMLInputElement>(null);

  useEffect(() => { firstRef.current?.focus(); }, []);

  useEffect(() => {
    if (!host) return;
    const show = () => setInvites(host.invites);
    show();
    return host.onInvitesChanged(show);
  }, [host]);

  const limit = host?.limit ?? null;
  const atLimit = limit !== null && invites.length >= limit;
  const canCreate = !creating && !atLimit && !!guestName.trim() && (!!host || !!hostName.trim());

  const handleCreate = async () => {
    if (!canCreate) return;
    setCreating(true);
    try {
      if (!host) saveCowriteName(hostName.trim());
      const session = host ?? await onStart(hostName.trim());
      await session.addInvite(guestName.trim(), role);
      setGuestName('');
      guestRef.current?.focus();
    } catch (err) {
      console.error('[cowrite] Could not create a code:', err);
      showToast(cowriteProblemText(err), 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async (invite: CowriteInvite) => {
    try {
      await copyText(formatInviteCode(invite.code, host!.wsUrl));
      setCopiedId(invite.id);
      setTimeout(() => setCopiedId((id) => (id === invite.id ? null : id)), 2000);
    } catch (err) {
      console.warn('[cowrite] Could not copy the code:', err);
      showToast(t('cowrite.copyFailed'), 'error');
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="dialog-box"
        style={{ maxWidth: 560 }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
      >
        <div className="dialog-header">{t('share.title', { title: scriptTitle })}</div>
        <form className="dialog-body" onSubmit={(e) => { e.preventDefault(); void handleCreate(); }}>
          <p className="cowrite-intro">{t('cowrite.intro')}</p>

          {!host && (
            <>
              <label className="dialog-label cowrite-label" htmlFor="cowrite-host-name">{t('cowrite.yourName')}</label>
              <input
                id="cowrite-host-name"
                ref={firstRef}
                className="dialog-input"
                value={hostName}
                onChange={(e) => setHostName(e.target.value)}
                disabled={creating}
              />
            </>
          )}

          <label className="dialog-label cowrite-label" htmlFor="cowrite-guest-name">{t('share.inviteLabel')}</label>
          <div className="cowrite-create">
            <input
              id="cowrite-guest-name"
              ref={(el) => { guestRef.current = el; if (host) firstRef.current = el; }}
              className="dialog-input"
              placeholder={t('share.namePlaceholder')}
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              disabled={creating}
            />
            <button type="submit" className="dialog-btn dialog-btn-primary" disabled={!canCreate}>
              {creating ? t('share.creating') : t('cowrite.create')}
            </button>
          </div>

          <fieldset className="cowrite-roles">
            <legend className="dialog-label cowrite-label">{t('share.permission')}</legend>
            <div className="collab-role-radios">
              {(['editor', 'viewer'] as const).map((value) => (
                <label key={value} className="collab-radio-label">
                  <input
                    type="radio"
                    name="cowrite-role"
                    value={value}
                    checked={role === value}
                    onChange={() => setRole(value)}
                  />
                  {value === 'editor' ? t('share.role.editor') : t('share.role.viewer')}
                </label>
              ))}
            </div>
          </fieldset>

          {limit !== null && (
            <p className="cowrite-note" role="status">
              {atLimit ? t('cowrite.problem.codeLimit', { limit }) : t('cowrite.inUse', { used: invites.length, limit })}
            </p>
          )}

          <p className="cowrite-warning" role="note">
            <FaExclamationTriangle aria-hidden="true" />
            <span>{t('cowrite.leakWarning')}</span>
          </p>

          {host && invites.length > 0 && (
            <div className="collab-sessions-list">
              {invites.map((invite) => (
                <div key={invite.id} className="collab-session-item">
                  <div className="collab-session-info">
                    <span className="collab-session-name">
                      {invite.label}
                      <span className={`collab-role-badge collab-role-${invite.role}`}>
                        {invite.role === 'editor' ? t('share.role.editor') : t('share.role.viewer')}
                      </span>
                    </span>
                    <span className="cowrite-code" dir="ltr">
                      {formatInviteCode(invite.code, host.wsUrl).split(/(?=@)/).map((part) => (
                        <span key={part} className="cowrite-code-part">{part}</span>
                      ))}
                    </span>
                  </div>
                  <div className="collab-session-actions">
                    <button
                      type="button"
                      className="collab-copy-btn"
                      onClick={() => void handleCopy(invite)}
                      aria-label={copiedId === invite.id
                        ? t('cowrite.copiedAria', { name: invite.label })
                        : t('cowrite.copyAria', { name: invite.label })}
                    >
                      {copiedId === invite.id ? t('share.copied') : t('cowrite.copyCode')}
                    </button>
                    <button
                      type="button"
                      className="collab-revoke-btn"
                      onClick={() => host.revokeInvite(invite.id)}
                      title={t('share.revokeTitle')}
                      aria-label={t('share.revokeAria', { name: invite.label })}
                    >
                      {t('share.revoke')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="cowrite-note">{t('cowrite.note')}</p>
        </form>

        <div className="dialog-footer">
          <div style={{ flex: 1 }} />
          <button className="dialog-btn" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default InviteCodeDialog;
