import { courseFlowTests } from './course-flow.ts';
import { openWithLibrary, test, expect, COURSES } from './support.ts';

courseFlowTests({
  name: 'built-in',
  family: 'built-in',
  open: (player) => openWithLibrary(player),
  // A course started from its bar follows the Options dialog's auto play.
  startAuto: async (player) => {
    await player.setOption(['Play options'], 'Auto play', true);
    await player.key('Enter');
  },
  nonstop: { play: 'built-in', result: 'built-in' },
  playTime: true,
});

test('a local fixed course waits for confirmation and Back keeps the course selected', async ({ player, page }) => {
  await openWithLibrary(player);
  await player.browseTo(COURSES, 'FIX GRADE');
  await player.key('Enter');
  const dialog = page.locator('dialog.course-start-dialog');
  await expect(dialog.locator('li')).toHaveCount(3);
  await expect(dialog).toContainText('Estimated playing time');
  expect((await player.state()).scene.kind).toBe('select');
  await dialog.getByRole('button', { name: 'Back' }).click();
  await expect(dialog).toHaveCount(0);
  expect((await player.state()).cursor?.bar?.title).toBe('FIX GRADE');
});
