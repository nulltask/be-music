import { describe, expect, test } from 'vite-plus/test';
import { DeferredDroppedFile } from './dropped-file.ts';
import { createRemoteDownloads, followRemoteLoad, remoteBytesOf } from './remote-downloads.ts';

const remote = (name: string, size?: number) => new DeferredDroppedFile({ name, file: () => undefined }, name, size);

describe('remoteBytesOf', () => {
  test('sums the remote files once each, and counts nothing for local ones', () => {
    const kick = remote('kick.wav', 10);
    expect(remoteBytesOf([kick, kick, remote('snare.wav', 5), remote('local.wav'), new Uint8Array(9), undefined])).toBe(
      15,
    );
  });
});

describe('followRemoteLoad', () => {
  test('reports the items as they are when nothing downloads', () => {
    const downloads = createRemoteDownloads();
    const reported: number[] = [];
    const progress = followRemoteLoad(0, (fraction) => reported.push(fraction), downloads);
    progress.items(0.25);
    downloads.add(100);
    expect(reported).toEqual([0.25]);
  });

  test('moves with the bytes that arrive, then with the items, and stops at close', () => {
    const downloads = createRemoteDownloads();
    downloads.add(1000);
    const reported: number[] = [];
    const progress = followRemoteLoad(200, (fraction) => reported.push(fraction), downloads);
    downloads.add(100);
    downloads.add(300);
    progress.items(0.5);
    progress.items(1);
    progress.close();
    downloads.add(50);
    expect(reported).toEqual([0.25, 0.5, 0.75, 1]);
  });
});

describe('createRemoteDownloads', () => {
  test('counts only real byte counts', () => {
    const downloads = createRemoteDownloads();
    downloads.add(Number.NaN);
    downloads.add(-4);
    downloads.add(7);
    expect(downloads.loadedBytes).toBe(7);
  });
});
