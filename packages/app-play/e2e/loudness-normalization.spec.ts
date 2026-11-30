import { expect, test } from './support.ts';

/** One `loudness` log line: its message and the details logged with it. */
type LoudnessLogLine = { message: string; details?: Record<string, unknown> };

/** The measurements the player kept in IndexedDB (`be-music-loudness`). */
function keptMeasurements(): Promise<Array<{ integratedLufs: number; truePeakDbtp: number; durationSeconds: number }>> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('be-music-loudness');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('measurements')) {
        db.close();
        resolve([]);
        return;
      }
      const all = db.transaction('measurements', 'readonly').objectStore('measurements').getAll();
      all.onsuccess = () => {
        db.close();
        resolve(all.result);
      };
      all.onerror = () => reject(all.error);
    };
  });
}

test('measures a chart once as it loads, and plays it from the kept measurement after', async ({ player }) => {
  const { page } = player;
  // Each play records whether the analysis card showed while it loaded, and what the analysis logged (the player's
  // `loudness` logger prints `%cloudness%c`, two styles, the message and its details through `console.info`).
  await page.addInitScript(() => {
    const seen: boolean[] = [];
    const lines: LoudnessLogLine[] = [];
    Object.assign(window, { testLoudnessCardSeen: seen, testLoudnessLog: lines });
    const info = console.info.bind(console);
    console.info = (...args: unknown[]) => {
      if (args[0] === '%cloudness%c' && typeof args[3] === 'string') {
        lines.push({
          message: args[3],
          ...(typeof args[4] === 'object' && args[4] !== null
            ? { details: JSON.parse(JSON.stringify(args[4])) as Record<string, unknown> }
            : {}),
        });
      }
      info(...args);
    };
    new MutationObserver(() => {
      const card = document.querySelector('#loudness-overlay');
      if (card?.classList.contains('visible') === true) seen.push(true);
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
  });
  await page.route('**/api/player-settings', (route) => route.fulfill({ status: 204 }));
  await player.open({ 'be-music.built-in-skin': 'plain' });
  await page.getByRole('button', { name: 'Close drop card' }).click();
  await page.locator('[data-service-header="settings"]').click();
  await player.setOption(['Play options'], 'Auto play', true);
  await player.setOption(['Audio'], 'Loudness normalization (next play)', true);
  await page.keyboard.press('Escape');

  const before = (await player.state()).loads;
  await page.evaluate(() => {
    // A loud two-second 440 Hz tone as 16-bit WAV, played as BGM from the first beat, and a keysound on a note.
    const wav = (seconds: number, amplitude: number): Uint8Array<ArrayBuffer> => {
      const rate = 44_100;
      const frames = Math.round(seconds * rate);
      const bytes = new Uint8Array(44 + frames * 2);
      const view = new DataView(bytes.buffer);
      const text = (offset: number, value: string) => {
        for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
      };
      text(0, 'RIFF');
      view.setUint32(4, 36 + frames * 2, true);
      text(8, 'WAVEfmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, rate, true);
      view.setUint32(28, rate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      text(36, 'data');
      view.setUint32(40, frames * 2, true);
      for (let index = 0; index < frames; index += 1) {
        view.setInt16(
          44 + index * 2,
          Math.round(amplitude * 32767 * Math.sin((2 * Math.PI * 440 * index) / rate)),
          true,
        );
      }
      return bytes;
    };
    const files = [
      new File([wav(2, 0.9)], 'tone.wav'),
      new File([wav(0.2, 0.5)], 'key.wav'),
      new File(['#TITLE Loudness\n#BPM 120\n#WAV01 tone.wav\n#WAV02 key.wav\n#00101:01\n#00111:02\n'], 'loudness.bms'),
    ];
    const drop = new Event('drop', { cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { items: [], files, types: ['Files'] } });
    window.dispatchEvent(drop);
  });
  await player.waitFor((state) => state.loads > before && !state.loading, 'the loudness chart');

  await player.key('Enter');
  await player.waitFor((state) => state.scene.kind === 'play' && (state.play?.seconds ?? -1) > 0, 'the first play');
  const loudnessLog = () =>
    page.evaluate(() => (window as unknown as { testLoudnessLog: LoudnessLogLine[] }).testLoudnessLog.slice());
  const applied = 'normalization gain applied as the chart starts';
  const messages = (lines: readonly LoudnessLogLine[]) =>
    // The store's write lands on its own, so its line comes in no fixed place.
    lines.map((line) => line.message).filter((message) => message !== 'measurement kept');
  const detailsOf = (lines: readonly LoudnessLogLine[], message: string) =>
    lines.find((line) => line.message === message)?.details;
  const cardSeen = () =>
    page.evaluate(() => (window as unknown as { testLoudnessCardSeen: boolean[] }).testLoudnessCardSeen.length);
  expect(await cardSeen()).toBeGreaterThan(0);
  await expect(page.locator('#loudness-overlay')).not.toHaveClass(/visible/);
  await expect.poll(() => page.evaluate(keptMeasurements)).toHaveLength(1);
  const [measured] = await page.evaluate(keptMeasurements);
  expect(Number.isFinite(measured!.integratedLufs)).toBe(true);
  expect(measured!.integratedLufs).toBeGreaterThan(-30);
  expect(measured!.truePeakDbtp).toBeLessThan(3);
  expect(measured!.durationSeconds).toBeGreaterThan(2);

  // The first play measured the mix, kept the result and started at the gain it settled on.
  await expect.poll(async () => messages(await loudnessLog())).toContain(applied);
  const first = await loudnessLog();
  expect(messages(first)).toEqual([
    'analysis started',
    'cache miss: measuring',
    'mix rendered',
    'mix measured',
    'gain settled',
    applied,
  ]);
  await expect.poll(async () => (await loudnessLog()).map((line) => line.message)).toContain('measurement kept');
  expect(detailsOf(first, 'mix measured')).toMatchObject({
    integratedLufs: measured!.integratedLufs,
    truePeakDbtp: measured!.truePeakDbtp,
  });
  const firstGain = detailsOf(first, 'gain settled');
  expect(firstGain).toMatchObject({ source: 'measurement', measuredLufs: measured!.integratedLufs });
  expect(detailsOf(first, applied)).toEqual({ gainDb: firstGain!.gainDb, gain: firstGain!.gain });

  // The same chart again: the kept measurement settles the gain, so nothing is analyzed and the card stays hidden.
  await page.evaluate(() => {
    (window as unknown as { testLoudnessCardSeen: boolean[] }).testLoudnessCardSeen.length = 0;
    (window as unknown as { testLoudnessLog: LoudnessLogLine[] }).testLoudnessLog.length = 0;
  });
  await player.key('F5');
  await player.waitFor(
    (state) => state.scene.kind === 'play' && (state.play?.seconds ?? -1) > 0 && (state.play?.seconds ?? 0) < 1,
    'the second play',
  );
  expect(await cardSeen()).toBe(0);
  expect(await page.evaluate(keptMeasurements)).toHaveLength(1);

  // The second play took the kept measurement: no render, no measurement, the same gain.
  await expect.poll(async () => messages(await loudnessLog())).toContain(applied);
  const second = await loudnessLog();
  expect(second.map((line) => line.message)).toEqual(['analysis started', 'cache hit', 'gain settled', applied]);
  expect(detailsOf(second, 'cache hit')).toMatchObject({ key: detailsOf(first, 'cache miss: measuring')!.key });
  expect(detailsOf(second, 'gain settled')).toMatchObject({
    source: 'cache',
    measuredLufs: firstGain!.measuredLufs,
    measuredTruePeakDbtp: firstGain!.measuredTruePeakDbtp,
    limitedBy: firstGain!.limitedBy,
    gainDb: firstGain!.gainDb,
  });
  expect(detailsOf(second, applied)).toEqual(detailsOf(first, applied));
});
