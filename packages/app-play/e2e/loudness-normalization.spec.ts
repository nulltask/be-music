import { expect, test } from './support.ts';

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
  // Each play records whether the analysis card showed while it loaded.
  await page.addInitScript(() => {
    const seen: boolean[] = [];
    Object.assign(window, { testLoudnessCardSeen: seen });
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

  // The same chart again: the kept measurement settles the gain, so nothing is analyzed and the card stays hidden.
  await page.evaluate(() => {
    (window as unknown as { testLoudnessCardSeen: boolean[] }).testLoudnessCardSeen.length = 0;
  });
  await player.key('F5');
  await player.waitFor(
    (state) => state.scene.kind === 'play' && (state.play?.seconds ?? -1) > 0 && (state.play?.seconds ?? 0) < 1,
    'the second play',
  );
  expect(await cardSeen()).toBe(0);
  expect(await page.evaluate(keptMeasurements)).toHaveLength(1);
});
