import { expect, test } from 'vite-plus/test';
import { transferText } from './transfer-text.ts';

test('the link to the transfers says whose answer they wait for', () => {
  const [en, ja] = [transferText('en').waiting, transferText('ja').waiting];
  expect(en({ incoming: 1, outgoing: 0 })).toBe('1 transfer waiting for your answer');
  expect(en({ incoming: 0, outgoing: 2 })).toBe('2 transfers waiting for the recipient');
  expect(en({ incoming: 2, outgoing: 1 })).toBe('2 transfers waiting for your answer, 1 for the recipient');
  expect(ja({ incoming: 1, outgoing: 0 })).toBe('承認待ちの転送が 1 件あります');
  expect(ja({ incoming: 0, outgoing: 2 })).toBe('相手の承認待ちの転送が 2 件あります');
  expect(ja({ incoming: 2, outgoing: 1 })).toBe('承認待ちの転送が 2 件、相手の承認待ちの転送が 1 件あります');
});
