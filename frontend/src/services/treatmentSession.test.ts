import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useProjectStore } from '../stores/projectStore';
import { openTreatmentSession } from './treatmentSession';

// The routing (scriptApi, projectStore) is real: which library a treatment is
// read from and written to is what went wrong. Only its two ends are stood in.
const ends = vi.hoisted(() => ({
  local: { getScript: vi.fn(), saveScript: vi.fn() },
  cloud: { saveScript: vi.fn() },
  offline: { getScript: vi.fn(), saveScript: vi.fn() },
  conflict: { resolve: vi.fn(), keep: vi.fn() },
}));
vi.mock('./api', () => ({ api: ends.local }));
vi.mock('./cloudApi', () => ({ cloudApi: ends.cloud }));
vi.mock('./offlineCloud', () => ({
  offlineCloud: ends.offline, resolveOfflineCloudConflict: ends.conflict.resolve, keepDeletedCloudScript: ends.conflict.keep,
}));
vi.mock('./deviceProjectSync', () => ({ refreshDeviceScript: vi.fn(async () => {}), wakeDeviceProjectSync: vi.fn() }));
vi.mock('../i18n', () => ({ t: (key: string) => key }));

const body = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const response = (title: string, text: string, extra = {}) => ({ meta: { id: 's', title, format: 'treatment' }, content: body(text), ...extra });
const draft = (title: string, text: string) => ({ title, content: body(text) });

beforeEach(() => {
  for (const end of Object.values(ends)) for (const fn of Object.values(end)) fn.mockReset().mockResolvedValue({});
  ends.local.getScript.mockRejectedValue(new Error('Script not found: s'));
  ends.offline.getScript.mockResolvedValue(response('Heist', 'one'));
  ends.conflict.resolve.mockResolvedValue('resolved');
  ends.conflict.keep.mockResolvedValue('new');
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

const settled = () => ends.conflict.resolve.mock.lastCall;

describe('settling a cloud conflict', () => {
  const blank = { title: 'Heist', content: { type: 'doc', content: [{ type: 'paragraph' }] } };

  it('passes on what is on screen instead of depending on a save', async () => {
    const session = await openCloud();
    ends.offline.saveScript.mockRejectedValue(new Error('refused'));
    await session.settle(draft('Heist', 'two'), { kind: 'device' });
    expect(settled()).toEqual(['cloud', 's', 'device', body('two'), undefined, 'refuse']);
  });

  it('can use the cloud version after all the text was cleared, keeping the stored text and not the blank page', async () => {
    const session = await openCloud();
    await expect(session.settle(blank, { kind: 'cloud' })).resolves.toMatchObject({ result: 'resolved', reload: true });
    expect(settled()).toEqual(['cloud', 's', 'cloud', undefined, undefined, 'refuse']);
  });

  it('says why a blank page is not uploaded over text', async () => {
    const session = await openCloud();
    await expect(session.settle(blank, { kind: 'device' })).rejects.toThrow('story:treatment.cloud.blankUpload');
    expect(ends.conflict.resolve).not.toHaveBeenCalled();
  });

  it('settles the text when the rename fails, reports it, and sends the rename again', async () => {
    const session = await openCloud();
    const refused = new Error('refused');
    ends.cloud.saveScript.mockRejectedValueOnce(refused);
    await expect(session.settle(draft('The Heist', 'two'), { kind: 'device' }))
      .resolves.toEqual({ result: 'resolved', reload: false, renameError: refused });
    await session.save(draft('The Heist', 'two'));
    expect(ends.cloud.saveScript).toHaveBeenCalledTimes(2);
    expect(ends.offline.saveScript).not.toHaveBeenCalled();
  });

  it('reports the failure to settle, not the rename that failed with it', async () => {
    const session = await openCloud();
    ends.cloud.saveScript.mockRejectedValueOnce(new Error('404'));
    ends.conflict.resolve.mockRejectedValueOnce(new Error('deleted'));
    await expect(session.settle(draft('The Heist', 'one'), { kind: 'cloud' })).rejects.toThrow('deleted');
  });

  it.each(['cloud', 'merged'] as const)('does not let a waiting autosave replace the %s version', async (kind) => {
    const session = await openCloud();
    await session.settle(draft('Heist', 'two'), { kind, content: kind === 'merged' ? body('merged') : undefined });
    await session.save(draft('Heist', 'two'));
    expect(ends.offline.saveScript).not.toHaveBeenCalled();
  });

  it('waits for a save already under way', async () => {
    const session = await openCloud();
    let finish = () => {};
    ends.offline.saveScript.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    const saving = session.save(draft('Heist', 'two'));
    const settling = session.settle(draft('Heist', 'two'), { kind: 'cloud' });
    await vi.waitFor(() => expect(ends.offline.saveScript).toHaveBeenCalled());
    expect(ends.conflict.resolve).not.toHaveBeenCalled();
    finish();
    await Promise.all([saving, settling]);
    expect(ends.conflict.resolve).toHaveBeenCalledTimes(1);
  });

  it('goes on saving when the conflict could not be settled', async () => {
    const session = await openCloud();
    ends.conflict.resolve.mockRejectedValueOnce(new Error('unreachable'));
    await expect(session.settle(draft('Heist', 'two'), { kind: 'cloud' })).rejects.toThrow('unreachable');
    await session.save(draft('Heist', 'two'));
    expect(ends.offline.saveScript).toHaveBeenCalledTimes(1);
  });

  it('loads the text again when the version kept is not the one on screen', async () => {
    const session = await openCloud();
    await expect(session.settle(blank, { kind: 'device', content: body('one') })).resolves.toMatchObject({ reload: true });
    expect(settled()?.[3]).toEqual(body('one'));
  });
});

describe('a treatment deleted from the cloud', () => {
  it('is saved as a new one from what is on screen, and the old one is not written again', async () => {
    const session = await openCloud();
    await expect(session.keepAsNew(draft('The Heist', 'two'))).resolves.toBe('new');
    expect(ends.conflict.keep).toHaveBeenCalledExactlyOnceWith('cloud', 's', 'The Heist', body('two'));
    await session.save(draft('The Heist', 'two'));
    expect(ends.offline.saveScript).not.toHaveBeenCalled();
    expect(ends.cloud.saveScript).not.toHaveBeenCalled();
  });

  it('goes on saving here when the new one could not be created', async () => {
    const session = await openCloud();
    ends.conflict.keep.mockRejectedValueOnce(new Error('no room'));
    await expect(session.keepAsNew(draft('Heist', 'two'))).rejects.toThrow('no room');
    await session.save(draft('Heist', 'two'));
    expect(ends.offline.saveScript).toHaveBeenCalledTimes(1);
  });

  it('is let go only when the writer says so', async () => {
    const session = await openCloud();
    ends.conflict.resolve.mockResolvedValueOnce('removed');
    await expect(session.settle(draft('Heist', 'two'), { kind: 'cloud', whenDeleted: 'remove' }))
      .resolves.toMatchObject({ result: 'removed' });
    expect(settled()?.[5]).toBe('remove');
    await session.save(draft('Heist', 'two'));
    expect(ends.offline.saveScript).not.toHaveBeenCalled();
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
