import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getApiBase } from '../config';
import { formatNumber } from '../i18n/format';
import { authedFetch } from '../services/authedFetch';
import { useSettingsStore } from '../stores/settingsStore';

type UsageLimit = { used: number; limit: number | null };
type Usage = { plan_label: string; files: UsageLimit; storage_bytes: UsageLimit };

function isUsageLimit(value: unknown): value is UsageLimit {
  if (!value || typeof value !== 'object') return false;
  const { used, limit } = value as Partial<UsageLimit>;
  return Number.isFinite(used) && (limit === null || Number.isFinite(limit));
}

function isUsage(value: unknown): value is Usage {
  if (!value || typeof value !== 'object') return false;
  const { plan_label, files, storage_bytes } = value as Partial<Usage>;
  return typeof plan_label === 'string' && isUsageLimit(files) && isUsageLimit(storage_bytes);
}

function formatStorage(value: number) {
  const options = { style: 'unit', maximumFractionDigits: 2 } as const;
  if (value >= 1e9) return formatNumber(value / 1e9, { ...options, unit: 'gigabyte' });
  if (value >= 1e6) return formatNumber(value / 1e6, { ...options, unit: 'megabyte' });
  if (value >= 1e3) return formatNumber(value / 1e3, { ...options, unit: 'kilobyte' });
  return formatNumber(value, { ...options, unit: 'byte' });
}

export default function AccountUsage() {
  const { t } = useTranslation('settings');
  const user = useSettingsStore((state) =>
    state.authVerified && state.collabAuth.user?.emailVerified ? state.collabAuth.user.id : null,
  );
  const base = getApiBase();
  const [response, setResponse] = useState<{ user: string; base: string; usage: Usage }>();

  useEffect(() => {
    if (!user || !base) return;
    const account = user;
    const abort = new AbortController();
    const current = () => !abort.signal.aborted && getApiBase() === base
      && useSettingsStore.getState().collabAuth.user?.id === user;
    const options = { signal: abort.signal };
    async function load() {
      try {
        // Servers without account limits answer 404: nothing to show.
        const usage = await authedFetch(`${base}/account/usage`, options, current);
        if (usage.ok && current()) {
          const value: unknown = await usage.json();
          if (isUsage(value) && current()) setResponse({ user: account, base, usage: value });
        }
      } catch {
        // Usage is optional when a server is offline or does not support it.
      }
    }
    void load();
    return () => abort.abort();
  }, [user, base]);

  const usage = response && response.user === user && response.base === base ? response.usage : null;
  if (!usage || (usage.files.limit === null && usage.storage_bytes.limit === null)) return null;

  return (
    <div className="settings-account-block">
      <div className="settings-account-title">{t('cloudUsage.title')}</div>
      <p>{usage.plan_label}</p>
      {([
        { label: t('cloudUsage.files'), usage: usage.files, format: formatNumber },
        { label: t('cloudUsage.storage'), usage: usage.storage_bytes, format: formatStorage },
      ]).map(({ label, usage: { used, limit }, format }) => limit !== null && (
        <div className="settings-cloud-usage" key={label}>
          <span>{label}</span>
          <bdi>{format(used)} / {format(limit)}</bdi>
          <meter aria-label={label} min={0} max={Math.max(1, limit)}
            value={Math.min(used, limit)} aria-valuetext={`${format(used)} / ${format(limit)}`} />
        </div>
      ))}
    </div>
  );
}
