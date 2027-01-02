import { nothing, render } from 'lit';
import { expect, test } from 'vite-plus/test';
import { playerLang, setPlayerLang } from '../../player-copy.ts';
import { readStoredPlayerLanguage } from '../../player-language.ts';
import { LANGUAGE_OPTIONS } from './language.ts';

test('Options remembers a language choice and follows language changes elsewhere', () => {
  const root = document.createElement('div');
  const original = playerLang();
  document.body.append(root);
  try {
    setPlayerLang('en');
    render(LANGUAGE_OPTIONS, root);
    const choice = (lang: string) => root.querySelector<HTMLInputElement>(`input[value="${lang}"]`)!;
    expect(choice('en').checked).toBe(true);
    choice('ja').click();
    expect(readStoredPlayerLanguage()).toBe('ja');
    expect(root.querySelector('legend')?.textContent).toBe('言語');
    setPlayerLang('en');
    expect(choice('en').checked).toBe(true);
    expect(choice('ja').checked).toBe(false);
  } finally {
    render(nothing, root);
    root.remove();
    setPlayerLang(original);
    localStorage.clear();
  }
});
