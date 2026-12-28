import { expect, test } from './support.ts';

type Probe = {
  branchStarts: { duration: number; when: number; scene: string | undefined }[];
  __beMusicTest?: { state(): { scene: { kind: string } } };
};

test('AUTO schedules only the selected branch at each Web Audio boundary', async ({ player }, info) => {
  await player.page.addInitScript(() => {
    const probe = window as unknown as Probe;
    probe.branchStarts = [];
    // oxlint-disable-next-line typescript/unbound-method -- Reflect.apply restores the node receiver.
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      if (this.buffer)
        probe.branchStarts.push({
          duration: Math.round(this.buffer.duration * 1000),
          when: Math.max(this.context.currentTime, args[0] ?? 0),
          scene: probe.__beMusicTest?.state().scene.kind,
        });
      Reflect.apply(start, this, args);
    };
  });
  await player.open();
  await player.drop('branch');
  await player.setOption(['Play options'], 'Auto play', true);
  await player.cursorTo((bar) => bar.title === 'Branch clock', 'branch chart');
  await player.key('Enter');
  await player.waitForResult(0);
  const replay = await player.lastReplay();
  expect(replay?.chart.conditionalBlocks?.map((block) => block.branch)).toEqual([0, 0, 0]);
  // The select screen previews the chart as it is listed, with its default branches, once the cursor rests on it.
  const sounds = await player.page.evaluate(() =>
    (window as unknown as Probe).branchStarts.filter((s) => s.scene !== 'select' && [137, 173].includes(s.duration)),
  );
  expect(sounds.map((s) => s.duration)).toEqual([137, 137, 137, 137, 137]);
  // Compare with the pre-scheduled BGM at bar 1. Host load varies, so report timing separately from correctness.
  const offsets = sounds.slice(1, 4).map(({ when }, i) => Math.round((when - sounds[0]!.when - i - 1) * 10000) / 10);
  await info.attach('branch offsets (ms)', { body: JSON.stringify(offsets), contentType: 'application/json' });
  console.log('Web Audio branch offsets (ms)', offsets);
});
