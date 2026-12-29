import { expect, PRESS_TIMING_LAUNCH_OPTIONS, test } from './support.ts';

// These specs time key presses against the chart clock; see `PRESS_TIMING_LAUNCH_OPTIONS`.
test.use({ launchOptions: PRESS_TIMING_LAUNCH_OPTIONS });

for (const skin of ['plain', 'native', 'synesthesia'] as const) {
  test(`beatoraja automatic display timing is recorded and replayed on ${skin}`, async ({ player }) => {
    await player.open({ 'be-music.built-in-skin': skin });
    await player.dropText('auto-timing.bms', '#TITLE Auto timing\n#BPM 120\n#RANK 3\n#00111:01\n#00311:01\n');
    await player.setOption(['Play options'], 'Judgment windows', 'beatoraja');
    await player.setOption(['Play options'], 'Auto judge timing', 'beatoraja');
    await player.setOption(['Play options'], 'Judge timing (ms)', 100);
    await player.cursorTo((bar) => bar.title === 'Auto timing', 'calibration chart');
    await player.key('Enter');
    // The note is at 2 s. One hit moves the timing from 30 ms late, a whole millisecond of a 30th, up to the 100 ms of
    // GOOD on 5 keys: press halfway between, since a runner's press lands some milliseconds off.
    await player.keyAtSeconds([2.065], 'KeyZ');
    await player.waitForResult(0);
    const replay = await player.lastReplay();
    expect(replay?.play.options).toMatchObject({ judgeTimingAutoAdjust: 'BEATORAJA', judgeTimingMs: 100 });
    expect(
      replay?.play.optionChanges?.some(
        (change) => typeof change.values.judgeTimingMs === 'number' && change.values.judgeTimingMs > 100,
      ),
    ).toBe(true);
    await player.leaveResult();
    await player.dropText('auto-timing.bmplay.json', JSON.stringify(replay));
    await player.waitForResult(1);
    // Playback consumes the recorded timeline; it must not run the calibration algorithm again.
    expect((await player.state()).results[1]?.judged).toEqual((await player.state()).results[0]?.judged);
  });
}

test('LR2 automatic judge timing steps 1 ms after ten late hits, is recorded and is kept', async ({ player }) => {
  await player.open();
  // Twelve notes, half a second apart from 2 s.
  await player.dropText(
    'lr2-auto-timing.bms',
    '#TITLE LR2 auto timing\n#BPM 120\n#RANK 3\n#00111:01010101\n#00211:01010101\n#00311:01010101\n',
  );
  await player.setOption(['Play options'], 'Judgment windows', 'LR2');
  await player.setOption(['Play options'], 'Auto judge timing', 'LR2 ON');
  await player.setOption(['Play options'], 'Judge timing (ms)', 100);
  expect(
    await player.page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('be-music.owner:guest:be-music.option-settings')!).settings
          .judgeTimingAutoAdjust,
    ),
  ).toBe('LR2-ON');
  await player.cursorTo((bar) => bar.title === 'LR2 auto timing', 'LR2 auto-timing chart');
  await player.key('Enter');
  // Press every note 20 ms late.
  await player.keyAtSeconds(
    Array.from({ length: 12 }, (_, index) => 2.02 + index * 0.5),
    'KeyZ',
  );
  await player.waitForResult(0);
  const replay = await player.lastReplay();
  expect(replay?.play.options).toMatchObject({ judgeTimingAutoAdjust: 'LR2-ON', judgeTimingMs: 100 });
  // Twelve late hits fill one window of ten: a single 1 ms step, later.
  expect(replay?.play.optionChanges?.map((change) => change.values.judgeTimingMs)).toEqual([101]);
  await player.leaveResult();
  // The adjusted timing is kept for the next play.
  expect(await player.readOption(['Play options'], 'Judge timing (ms)')).toBe(101);
  expect(await player.readOption(['Play options'], 'Auto judge timing')).toBe('LR2 ON');
});
