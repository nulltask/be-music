import { renderHTML } from '@be-music/service-web-theme/server';
import { expect, test } from 'vite-plus/test';
import { messagesFor } from './i18n/index.ts';
import { ReplayStatsCard } from './replay-stats.ts';

test('mobile statistics include the clear rate and both timing counts for each ruleset', () => {
  const output = renderHTML(
    ReplayStatsCard(
      [{ ruleset: 'lr2', players: 2, plays: 4, clears: 3, fast: 123, slow: 45, failures: Array(10).fill(0) }],
      messagesFor('ja'),
    ),
  );
  expect(output).toMatch(/<dl[^>]*>.*クリア率.*75\.0%.*FAST \/ SLOW.*123 \/ 45.*<\/dl>/s);
});
