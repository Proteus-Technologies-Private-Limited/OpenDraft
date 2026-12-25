import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocationEntry } from '../services/api';

let stored: LocationEntry[] = [];
vi.mock('../services/api', () => ({
  api: {
    listLocations: vi.fn(async () => structuredClone(stored)),
    updateLocation: vi.fn(async (_projectId: string, id: string, patch: Partial<LocationEntry>) => {
      stored = stored.map((l) => (l.id === id ? { ...l, ...patch } : l));
      return structuredClone(stored.find((l) => l.id === id)!);
    }),
  },
}));

import { useLocationStore } from './locationStore';
import { buildLocation, withPin } from '../utils/locationData';

const pinIds = (list: LocationEntry[]) => list[0].map!.pins.map((p) => p.locationId);

describe('revise', () => {
  beforeEach(async () => {
    const map = { imageAssetId: 'a1', pins: [{ locationId: 'inn', x: 0.1, y: 0.1 }] };
    stored = [buildLocation({ name: 'Town', map }, 'town', 'now')];
    await useLocationStore.getState().load('p', true);
  });

  it('keeps a pin a co-writer added after the list was read', async () => {
    stored = [{ ...stored[0], map: withPin(stored[0].map!, 'mill', 0.5, 0.5) }];
    await useLocationStore.getState().revise('p', 'town', (l) => ({ map: withPin(l.map!, 'inn', 0.9, 0.1) }));
    expect(pinIds(stored)).toEqual(['inn', 'mill']);
    expect(stored[0].map!.pins[0].x).toBe(0.9);
    // And the co-writer's pin shows here too.
    expect(pinIds(useLocationStore.getState().locations)).toEqual(['inn', 'mill']);
  });

  it('refuses a location deleted since', async () => {
    stored = [];
    await expect(useLocationStore.getState().revise('p', 'town', () => ({ notes: 'x' }))).rejects.toThrow();
  });
});
