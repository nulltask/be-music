import { expect, it } from 'vite-plus/test';
import { guestAction } from './guest-action.ts';

it('only suggests enabled providers that are not linked yet', () => {
  const both = { google: true, discord: true };
  expect(guestAction('ja', both)).toBe('パスキーを追加するか、Google または Discord と連携してください。');
  expect(guestAction('en', { ...both, linkedGoogle: true })).toBe('Add a passkey or link Discord.');
  expect(guestAction('en', { ...both, linkedDiscord: true })).toBe('Add a passkey or link Google.');
  expect(guestAction('ja', { google: false, discord: false })).toBe('パスキーを追加してください。');
});
