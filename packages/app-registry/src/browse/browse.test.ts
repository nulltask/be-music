import { describe, expect, test } from 'vite-plus/test';
import { manifestTarget } from './browse.ts';

const REGISTRY = 'https://registry.be-music.app';
const ID = '0d1f6a1e-1f3c-4b5a-9d2e-7c8b9a0f1e2d';

describe('manifestTarget', () => {
  test('reads the Distribution of a canonical manifest URL, with or without its digest', () => {
    expect(manifestTarget(`${REGISTRY}/v0/distributions/${ID}/releases/3/manifest`, REGISTRY)).toEqual({
      distributionId: ID,
    });
    expect(manifestTarget(`${REGISTRY}/v0/distributions/${ID}/releases/3/manifest?d=abc`, REGISTRY)).toEqual({
      distributionId: ID,
    });
    expect(manifestTarget(`/v0/distributions/${ID}/releases/3/manifest`, REGISTRY)).toEqual({ distributionId: ID });
  });

  test('reads the Release of a short manifest URL', () => {
    expect(manifestTarget(`${REGISTRY}/v0/releases/${ID}/manifest`, REGISTRY)).toEqual({ releaseId: ID });
  });

  test('names nothing on another site or at another path', () => {
    expect(manifestTarget(`https://elsewhere.example/v0/releases/${ID}/manifest`, REGISTRY)).toBeUndefined();
    expect(manifestTarget(`${REGISTRY}/v0/releases/${ID}`, REGISTRY)).toBeUndefined();
    expect(manifestTarget(`${REGISTRY}/v0/distributions/${ID}/releases/0/manifest`, REGISTRY)).toBeUndefined();
    expect(manifestTarget(`${REGISTRY}/v0/releases/not-an-id/manifest`, REGISTRY)).toBeUndefined();
  });
});
