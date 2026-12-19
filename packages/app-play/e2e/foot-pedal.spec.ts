import { expect, test } from './support.ts';

test('LR2 type 19 draws the pedal and scratch in separate lanes', async ({ player }, info) => {
  await player.open();
  await player.drop('pedal-skin');
  await player.dropText(
    'lanes.bme',
    [
      '#TITLE Pedal lanes',
      '#BPM 120',
      '#00111:01',
      '#00226:0101010101010101',
      '#00216:0101010101010101',
      '#00411:01',
    ].join('\n'),
  );
  await player.cursorTo((bar) => bar.title === 'Pedal lanes', 'pedal chart');
  await player.key('Enter');
  const playing = await player.waitFor((state) => (state.play?.seconds ?? 0) > 3.9, 'pedal notes', 30000);
  expect(playing.scene.family).toBe('lr2');
  await player.key('Pause');
  const png = await player.page.screenshot({ path: info.outputPath('pedal.png') });
  const counts = await player.page.evaluate(async (base64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + base64;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
    let pedal = 0,
      scratch = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const left = (i / 4) % img.width < img.width / 2;
      if (left && pixels[i] === 224 && pixels[i + 1] === 128 && pixels[i + 2] === 32) pedal++;
      if (!left && pixels[i] === 64 && pixels[i + 1] === 176 && pixels[i + 2] === 96) scratch++;
    }
    return { pedal, scratch };
  }, png.toString('base64'));
  expect(counts.pedal).toBeGreaterThan(30);
  expect(counts.scratch).toBeGreaterThan(30);
});
