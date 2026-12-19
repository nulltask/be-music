import { describe, expect, test } from 'vite-plus/test';
import {
  opensDropPromptAtLaunch,
  parseURLMediaParams,
  resolveURLLoadFetchURL,
  URL_LOAD_PROXY_PATH,
} from './url-load.ts';

describe('URL media auto-load helpers', () => {
  test('parseURLMediaParams extracts optional music and skin URLs', () => {
    const params = parseURLMediaParams(
      'http://localhost:5174/?music=https%3A%2F%2Fassets.example%2Fmusic.zip&skin=https%3A%2F%2Fassets.example%2Fskin.zip',
    );

    expect(params.musicURL).toBe('https://assets.example/music.zip');
    expect(params.skinURL).toBe('https://assets.example/skin.zip');
  });

  test('parseURLMediaParams extracts a Registry release manifest URL', () => {
    const params = parseURLMediaParams('http://localhost:5174/?release=https%3A%2F%2Fregistry.example%2Fm.json');
    expect(params).toEqual({
      musicURL: undefined,
      skinURL: undefined,
      releaseURL: 'https://registry.example/m.json',
    });
  });

  test('opensDropPromptAtLaunch skips the drop card for links that bring charts', () => {
    expect(opensDropPromptAtLaunch('http://localhost:5174/')).toBe(true);
    expect(opensDropPromptAtLaunch('http://localhost:5174/?skin=https%3A%2F%2Fassets.example%2Fskin.zip')).toBe(true);
    expect(opensDropPromptAtLaunch('http://localhost:5174/?course=018bcfe5-6800-7000-8000-000000000001')).toBe(false);
    expect(opensDropPromptAtLaunch('http://localhost:5174/?release=https%3A%2F%2Fregistry.example%2Fm.json')).toBe(
      false,
    );
    expect(opensDropPromptAtLaunch('http://localhost:5174/?music=https%3A%2F%2Fassets.example%2Fmusic.zip')).toBe(
      false,
    );
    expect(
      opensDropPromptAtLaunch('http://localhost:5174/library/add?type=table&id=0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b'),
    ).toBe(false);
    // An add link with an unreadable target opens no dialog, so the card stays.
    expect(opensDropPromptAtLaunch('http://localhost:5174/library/add?type=table&id=nope')).toBe(true);
  });

  test('resolveURLLoadFetchURL routes cross-origin archives through the same-origin proxy', () => {
    const resolved = resolveURLLoadFetchURL(
      'https://assets.be-music.app/LR2beta3.zip',
      'http://localhost:5174/player?skin=https://assets.be-music.app/LR2beta3.zip',
    );
    const proxy = new URL(resolved);

    expect(proxy.origin).toBe('http://localhost:5174');
    expect(proxy.pathname).toBe(URL_LOAD_PROXY_PATH);
    expect(proxy.searchParams.get('url')).toBe('https://assets.be-music.app/LR2beta3.zip');
  });

  test('resolveURLLoadFetchURL keeps same-origin archive URLs direct', () => {
    expect(resolveURLLoadFetchURL('/packs/music.zip', 'http://localhost:5174/player')).toBe(
      'http://localhost:5174/packs/music.zip',
    );
  });

  test('resolveURLLoadFetchURL rejects unsupported protocols', () => {
    expect(() => resolveURLLoadFetchURL('ftp://assets.example/music.zip', 'http://localhost:5174/')).toThrow(
      'only supports http(s)',
    );
  });

  test('resolveURLLoadFetchURL rejects cross-origin http archive URLs', () => {
    expect(() => resolveURLLoadFetchURL('http://assets.example/music.zip', 'http://localhost:5174/')).toThrow(
      'cross-origin URL auto-load only supports https URLs',
    );
  });
});
