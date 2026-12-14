import { describe, expect, test } from 'vite-plus/test';
import { centerSquare } from './avatar.ts';

describe('centerSquare', () => {
  test('keeps the middle of a wide image', () => {
    expect(centerSquare(400, 200)).toEqual({ x: 100, y: 0, size: 200 });
  });
  test('keeps the middle of a tall image', () => {
    expect(centerSquare(300, 500)).toEqual({ x: 0, y: 100, size: 300 });
  });
  test('keeps a square whole', () => {
    expect(centerSquare(256, 256)).toEqual({ x: 0, y: 0, size: 256 });
  });
});
