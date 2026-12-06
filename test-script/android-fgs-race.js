// Table Read foreground-service race (PR #355), driven over the debug WebView:
//
//   node test-script/android-webview-eval.mjs "$(cat test-script/android-fgs-race.js)"
//
// Starts read A, then stops it and starts read B 300 ms later, the way a writer
// pressing Play again right after Stop does. With a probe build that sleeps
// between stopForeground() and stopSelf() in TableReadService.update(), the old
// stopSelf() kills the service while B's startForegroundService() is still
// unanswered, and Android crashes the app with
// ForegroundServiceDidNotStartInTimeException. Check `adb logcat` afterwards.
(async () => {
  const invoke = (request) => window.__TAURI_INTERNALS__.invoke('tts_table_read', { request });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const labels = { title: 'Table Read', play: 'Play', pause: 'Pause', stop: 'Stop', next: 'Next', previous: 'Previous' };
  const lines = Array.from({ length: 6 }, (_, i) => ({
    text: `Synthetic test line number ${i + 1}, long enough to keep speaking for a few seconds.`,
    voice: null, rate: 1, pitch: 1, gap: 200,
  }));
  const log = [];
  const step = async (label, request) => {
    try { log.push([label, await request]); } catch (err) { log.push([label, `error: ${err}`]); }
  };
  const a = `race-a-${Date.now()}`;
  const b = `race-b-${Date.now()}`;
  await step('start A', invoke({ action: 'start', session: a, lines, index: 0, offset: 0, labels }));
  await wait(2500);
  await step('A before stop', invoke({ action: 'snapshot', session: a }));
  const stopA = invoke({ action: 'stop', session: a });
  await wait(300);
  const startB = invoke({ action: 'start', session: b, lines, index: 0, offset: 0, labels });
  await step('stop A', stopA);
  await step('start B', startB);
  await wait(3000);
  await step('B after 3 s', invoke({ action: 'snapshot', session: b }));
  await step('stop B', invoke({ action: 'stop', session: b }));
  return log;
})()
