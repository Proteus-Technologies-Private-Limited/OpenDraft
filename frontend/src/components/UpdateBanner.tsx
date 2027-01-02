import React, { useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
  scheduleUpdateCheck,
  onUpdateAvailable,
  openUpdatePage,
  snoozeUpdate,
  dismissUpdate,
  type AvailableUpdate,
} from '../services/updateCheck';
import { stageDesktopUpdate, installDesktopUpdate } from '../services/desktopUpdate';
import { getAppVersion } from '../services/diagnostics';

/**
 * A newer OpenDraft is out (issue #106).
 *
 * A notice in the corner (a strip along the bottom of a phone), not a dialog: a writer who opened the app
 * to write should not have to clear a modal first, and nothing here is urgent.
 * Dismiss is deliberately the last and plainest of the three, because it is
 * the only one that cannot be undone from here.
 *
 * All of the once-only reasoning lives in services/updateCheck.ts; this
 * component only renders what that decides and reports back which button was
 * pressed.
 */
const UpdateBanner: React.FC = () => {
  const { t } = useTranslation(['collab', 'common', 'menu']);
  const [update, setUpdate] = useState<AvailableUpdate | null>(null);
  const [phase, setPhase] = useState<
    'offer' | 'downloading' | 'ready' | 'installing' | 'blocked' | 'failed' | 'move'
  >('offer');
  const [percent, setPercent] = useState(0);
  const active = useRef(false);
  const [isMobile, setIsMobile] = useState(
    typeof window !== 'undefined' && window.innerWidth < 600,
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 600);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    // Subscribe before scheduling, so a manual Help → Check for Updates and
    // the launch check both land here.
    const unsubscribe = onUpdateAvailable((next) => {
      if (active.current) return;
      setPhase('offer');
      setUpdate(next);
    });
    scheduleUpdateCheck();
    return unsubscribe;
  }, []);

  if (!update) return null;

  const later = () => {
    snoozeUpdate();
    setUpdate(null);
  };

  const never = () => {
    dismissUpdate(update.version);
    setUpdate(null);
  };

  const busy = phase === 'downloading' || phase === 'installing';
  const ready = phase === 'ready' || phase === 'blocked';

  const external = () => {
    void openUpdatePage(update);
    setUpdate(null);
  };

  const run = async () => {
    if (active.current) return;
    if (!update.format || update.format === 'DEB' || update.format === 'RPM') return external();
    active.current = true;
    try {
      if (ready) {
        setPhase('installing');
        await installDesktopUpdate(update.version);
      } else {
        setPercent(0);
        setPhase('downloading');
        if (await stageDesktopUpdate(update.version, setPercent)) setPhase('ready');
        else external(); // No native updater in this build.
      }
    } catch (err) {
      if (err === 'busy' && ready) setPhase('blocked');
      else if (err === 'move') setPhase('move');
      else {
        console.warn('[update] Could not update OpenDraft:', err);
        setPhase('failed');
      }
    } finally {
      active.current = false;
    }
  };

  const button = (primary: boolean): React.CSSProperties => ({
    background: primary ? '#e67e22' : 'transparent',
    color: '#fff',
    border: primary ? 'none' : '1px solid rgba(255,255,255,0.35)',
    borderRadius: 6,
    padding: '8px 16px',
    fontSize: 13,
    fontWeight: primary ? 600 : 400,
    cursor: busy ? 'wait' : 'pointer',
    whiteSpace: 'nowrap',
    flex: isMobile ? 1 : 'none',
  });

  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        // Clear of the side bar and the footer.
        ...(isMobile ? { left: 0, right: 0, bottom: 0 } : { insetInlineEnd: 56, bottom: 40, maxWidth: 'calc(100vw - 80px)', borderRadius: 10 }),
        zIndex: 150000,
        background: '#1a1a2e',
        ...(isMobile ? { borderTop: '1px solid rgba(255,255,255,0.15)' } : { border: '1px solid rgba(255,255,255,0.15)' }),
        boxShadow: '0 -2px 12px rgba(0,0,0,0.35)',
        padding: '12px 16px',
        // iPhone home indicator; harmless everywhere else.
        ...(isMobile ? { paddingBottom: 'calc(12px + env(safe-area-inset-bottom, 0px))' } : {}),
        display: 'flex',
        flexDirection: isMobile ? 'column' : 'row',
        alignItems: isMobile ? 'stretch' : 'center',
        gap: 12,
      }}
    >
      <div style={{ flex: 1, color: '#fff', fontSize: 13, lineHeight: 1.5 }}>
        {phase === 'downloading' ? <>{t('menu:manual.downloading')} {percent > 0 && `${percent}%`}</>
          : phase === 'installing' ? t('menu:manual.updating')
          : phase === 'blocked' ? t('update.blocked')
          : phase === 'failed' ? t('update.failed', { format: update.format })
          : phase === 'move' ? t('update.move')
          : phase === 'ready' ? <strong>OpenDraft {update.version}</strong>
          : <Trans
              ns="collab"
              i18nKey="update.available"
              values={{ version: update.version, current: getAppVersion() }}
              components={{ strong: <strong style={{ fontWeight: 600 }} /> }}
            />}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {!busy && phase !== 'move' && (
          <button onClick={run} style={button(true)}>
            {ready ? t('update.restart') : phase === 'failed' ? t('common:retry') : t('update.update')}
          </button>
        )}
        {phase === 'failed' && <button onClick={external} style={button(false)}>{update.format} ↗</button>}
        {!busy && <button onClick={later} style={button(false)}>{t('update.remindLater')}</button>}
        {phase === 'offer' && <button onClick={never} style={button(false)}>{t('common:dismiss')}</button>}
      </div>
    </div>
  );
};

export default UpdateBanner;
