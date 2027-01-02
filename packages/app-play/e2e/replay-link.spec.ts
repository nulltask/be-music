import { readFile } from 'node:fs/promises';
import { COURSES, expect, openWithLibrary, smokeGroup, SONGS, test } from './support.ts';

/** A Scoreboard score page's "Watch the replay" link (`?replay=<score ID>`), with the Scoreboard API mocked. */
const SCORE = 'linked-score';

test('a replay link waits for its chart, then plays the replay on it', smokeGroup(2), async ({ player, page }) => {
  await openWithLibrary(player);
  await player.setOption(['Play options'], 'Auto play', true);
  await player.browseTo(SONGS, 'Fixture A');
  await player.key('Enter');
  await player.waitForResult(0);
  const replay = await player.lastReplay();
  if (replay === undefined) throw new Error('the play recorded no replay');

  await page.route(`**/api/v0/scores/${SCORE}/replay`, (route) => route.fulfill({ json: replay }));
  await player.open({}, { replay: SCORE });
  const dialog = page.locator('#replay-link');
  await expect(dialog).toContainText('Fixture A');
  await expect(dialog).toContainText('not in your library');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);

  // The chart arrives: the link offers its replay again, and its button starts it.
  await player.drop('songs', { prefix: SONGS });
  await dialog.getByRole('button', { name: 'Watch' }).click();
  const state = await player.waitFor(
    (current) => current.scene.kind === 'play' && current.play?.replay === true,
    'the linked replay to start',
  );
  expect(state.status).toBe('Replaying: Fixture A');
  expect(new URL(page.url()).searchParams.has('replay')).toBe(false);
});

test('a link to a replay that is not public says so', async ({ player, page }) => {
  await page.route(`**/api/v0/scores/${SCORE}/replay`, (route) => route.fulfill({ status: 404, json: {} }));
  await player.open({}, { replay: SCORE });
  const dialog = page.locator('#replay-link');
  await expect(dialog.getByRole('alert')).toContainText('does not exist');
  await dialog.getByRole('button', { name: 'Close' }).click();
  expect(new URL(page.url()).searchParams.has('replay')).toBe(false);
});

test('a course replay link names its missing stages, then plays the run once they are loaded', async ({
  player,
  page,
}) => {
  await openWithLibrary(player);
  await player.setOption(['Library & records', 'Replay saving'], 'Auto-download replays', true);
  await player.setOption(['Play options'], 'Auto play', true);
  const download = page.waitForEvent('download', { timeout: 180_000 });
  await player.browseTo(COURSES, 'FIX NONSTOP');
  await player.startCourse();
  await player.waitForResult(0);
  const body = await readFile(await (await download).path(), 'utf8');

  await page.route('**/api/v0/course-scores/linked-run/replay', (route) =>
    route.fulfill({ body, contentType: 'application/json' }),
  );
  await player.open({}, { 'course-replay': 'linked-run' });
  const dialog = page.locator('#replay-link');
  await expect(dialog).toContainText('FIX NONSTOP');
  await expect(dialog.locator('li').first()).toContainText('Stage 1:');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);

  await player.drop('songs', { prefix: SONGS });
  await dialog.getByRole('button', { name: 'Watch' }).click();
  await player.waitFor(
    (state) => state.scene.kind === 'play' && state.play?.replay === true && state.play.title === 'FIX NONSTOP',
    'the linked course replay to start',
  );
  expect(new URL(page.url()).searchParams.has('course-replay')).toBe(false);
});
