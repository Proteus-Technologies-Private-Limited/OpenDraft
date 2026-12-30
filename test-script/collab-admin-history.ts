/**
 * Checks the admin console's chart history: it reaches back as many hours as
 * set, never holds more than 360 points, keeps spikes when it joins points, and
 * leaves a one-hour history sample by sample. Feeds made-up samples straight to
 * the collector; starts no server.
 *
 *   cd collab-server && NODE_PATH=$PWD/node_modules \
 *     npx ts-node -P tsconfig.json --transpile-only ../test-script/collab-admin-history.ts
 */
import * as assert from 'assert';
import * as path from 'path';

const SRC = path.resolve(__dirname, '../collab-server/src');
type LiveStats = typeof import('../collab-server/src/services/liveStats');
type Config = typeof import('../collab-server/src/config');

/** A fresh copy each time, so one check's history does not reach the next. */
function load<T>(file: string): T {
  for (const key of Object.keys(require.cache)) if (key.startsWith(SRC)) delete require.cache[key];
  return require(path.join(SRC, file)) as T;
}

const START = Date.UTC(2026, 0, 1);
const STEP = 10_000;

function feed(hours: number, fedHours: number, rss: (i: number) => number = () => 80) {
  const stats = load<LiveStats>('services/liveStats');
  const count = fedHours * 360;
  let most = 0;
  for (let i = 0; i < count; i++) {
    stats.addToHistory({ t: START + i * STEP, cpu: i % 2 ? 4 : 2, procCpu: 1, memPct: 50, rssMb: rss(i), loopLagMs: 20, ws: 1, rps: 0.5 }, hours);
    most = Math.max(most, stats.getHistory().length);
  }
  const samples = stats.getHistory();
  return { samples, most, latest: stats.getLatestSample(), end: START + (count - 1) * STEP };
}

const checks: Record<string, () => void> = {
  'one hour is kept sample by sample, as before': () => {
    const { samples, most } = feed(1, 3);
    assert.strictEqual(samples.length, 360);
    assert.strictEqual(most, 360);
    assert.strictEqual(samples[1].t - samples[0].t, STEP);
  },
  'sixty hours fit in 360 points': () => {
    const { samples, most, end } = feed(60, 130);
    assert.ok(most <= 360, `held ${most} points`);
    const reach = (end - samples[0].t) / 3600_000;
    assert.ok(reach > 59.5 && reach <= 60, `reaches back ${reach} h`);
    for (let i = 1; i < samples.length; i++) assert.ok(samples[i].t > samples[i - 1].t, 'out of order');
  },
  'nothing is lost while the history fills up': () => {
    for (const fed of [1, 2, 7, 30]) {
      const { samples } = feed(60, fed);
      assert.ok((samples[0].t - START) / 1000 <= 640, `${fed} h in, the start was already gone`);
      assert.ok(samples.length >= 180, `${fed} h in, only ${samples.length} points`);
    }
  },
  'a spike survives, averages stay averages': () => {
    const { samples, latest } = feed(60, 50, (i) => (i === 5000 ? 400 : 80));
    assert.strictEqual(samples.filter((s) => s.rssMb === 400).length, 1);
    assert.strictEqual(samples[10].cpu, 3);
    assert.strictEqual(latest!.cpu, 4);
  },
  'the setting defaults to 60 and refuses nonsense': () => {
    for (const [value, hours] of [[undefined, 60], ['', 60], ['lots', 60], ['0', 60], ['-5', 60], ['24', 24]] as const) {
      if (value === undefined) delete process.env.ADMIN_HISTORY_HOURS; else process.env.ADMIN_HISTORY_HOURS = value;
      assert.strictEqual(load<Config>('config').config.adminHistoryHours, hours, `for ${value}`);
    }
  },
};

for (const [name, run] of Object.entries(checks)) {
  try { run(); console.log(`ok   ${name}`); } catch (error) { console.error(`FAIL ${name}\n`, error); process.exitCode = 1; }
}
