import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useProjectStore } from '../stores/projectStore';
import { openTreatmentSession } from './treatmentSession';

// The routing (scriptApi, projectStore) is real: which library a treatment is
// read from and written to is what went wrong. Only its two ends are stood in.
const ends = vi.hoisted(() => ({
  local: { getScript: vi.fn(), saveScript: vi.fn() },
  cloud: { saveScript: vi.fn() },
  offline: { getScript: vi.fn(), saveScript: vi.fn() },
}));
vi.mock('./api', () => ({ api: ends.local }));
vi.mock('./cloudApi', () => ({ cloudApi: ends.cloud }));
vi.mock('./offlineCloud', () => ({ offlineCloud: ends.offline }));
vi.mock('./deviceProjectSync', () => ({ refreshDeviceScript: vi.fn(async () => {}), wakeDeviceProjectSync: vi.fn() }));
vi.mock('../i18n', () => ({ t: (key: string) => key }));

const body = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const response = (title: string, text: string, extra = {}) => ({ meta: { id: 's', title, format: 'treatment' }, content: body(text), ...extra });
const draft = (title: string, text: string) => ({ title, content: body(text) });

beforeEach(() => {
  for (const end of Object.values(ends)) for (const fn of Object.values(end)) fn.mockReset().mockResolvedValue({});
  ends.local.getScript.mockRejectedValue(new Error('Script not found: s'));
  ends.offline.getScript.mockResolvedValue(response('Heist', 'one'));
  useProjectStore.setState({ cloudProjects: { cloud: true }, cloudScripts: {} });
});

async function openCloud() {
  const session = openTreatmentSession('cloud', 's');
  await session.load();
  session.opened(draft('Heist', 'one'));
  return session;
}

describe('a treatment in a cloud project', () => {
  it('opens from the cloud, not the library on this device', async () => {
    const loaded = await openTreatmentSession('cloud', 's').load();
    expect(loaded.content).toEqual(body('one'));
    expect(ends.local.getScript).not.toHaveBeenCalled();
  });

  it('saves text through the offline queue, without the title that would bypass it', async () => {
    await (await openCloud()).save(draft('Heist', 'two'));
    expect(ends.offline.saveScript).toHaveBeenCalledExactlyOnceWith('cloud', 's', body('two'));
    expect(ends.cloud.saveScript).not.toHaveBeenCalled();
    expect(ends.local.saveScript).not.toHaveBeenCalled();
  });

  it('sends a rename on its own, leaving the text alone', async () => {
    await (await openCloud()).save(draft('The Heist', 'one'));
    expect(ends.cloud.saveScript).toHaveBeenCalledExactlyOnceWith('cloud', 's', { title: 'The Heist' });
    expect(ends.offline.saveScript).not.toHaveBeenCalled();
  });

  it('keeps the text when the rename cannot be sent, and sends the rename next time', async () => {
    const session = await openCloud();
    ends.cloud.saveScript.mockRejectedValueOnce(new Error('offline'));
    await expect(session.save(draft('The Heist', 'two'))).rejects.toThrow('offline');
    expect(ends.offline.saveScript).toHaveBeenCalledExactlyOnceWith('cloud', 's', body('two'));
    await session.save(draft('The Heist', 'two'));
    expect(ends.cloud.saveScript).toHaveBeenCalledTimes(2);
    expect(ends.offline.saveScript).toHaveBeenCalledTimes(1);
  });

  it('refuses one that is edited live, which this editor cannot join', async () => {
    ends.offline.getScript.mockResolvedValue(response('Heist', 'one', { live: true }));
    await expect(openTreatmentSession('cloud', 's').load()).rejects.toThrow('projects:view.sharedTreatment');
  });
});

describe('saving', () => {
  it('writes nothing until the treatment has opened, so a failed load cannot blank it', async () => {
    ends.offline.getScript.mockRejectedValue(new Error('unreachable'));
    const session = openTreatmentSession('cloud', 's');
    await expect(session.load()).rejects.toThrow('unreachable');
    await session.save(draft('Untitled Treatment', 'x'));
    expect(ends.offline.saveScript).not.toHaveBeenCalled();
    expect(ends.cloud.saveScript).not.toHaveBeenCalled();
  });

  it('retries text whose save failed', async () => {
    const session = await openCloud();
    ends.offline.saveScript.mockRejectedValueOnce(new Error('full'));
    await expect(session.save(draft('Heist', 'two'))).rejects.toThrow('full');
    await session.save(draft('Heist', 'two'));
    expect(ends.offline.saveScript).toHaveBeenCalledTimes(2);
  });

  it('runs one save at a time, so going back to the first text is still saved', async () => {
    const session = await openCloud();
    let finish = () => {};
    ends.offline.saveScript.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    const first = session.save(draft('Heist', 'two'));
    const second = session.save(draft('Heist', 'one'));
    await vi.waitFor(() => expect(ends.offline.saveScript).toHaveBeenCalledTimes(1));
    finish();
    await Promise.all([first, second]);
    expect(ends.offline.saveScript.mock.calls.map(call => call[2])).toEqual([body('two'), body('one')]);
  });
});

it('a treatment on this device still opens and saves there, title and text together', async () => {
  ends.local.getScript.mockResolvedValue(response('Heist', 'one'));
  const session = openTreatmentSession('device', 's');
  expect((await session.load()).content).toEqual(body('one'));
  session.opened(draft('Heist', 'one'));
  await session.save(draft('The Heist', 'two'));
  expect(ends.local.saveScript).toHaveBeenCalledExactlyOnceWith('device', 's', draft('The Heist', 'two'));
  expect(ends.offline.getScript).not.toHaveBeenCalled();
  expect(ends.offline.saveScript).not.toHaveBeenCalled();
  expect(ends.cloud.saveScript).not.toHaveBeenCalled();
});
