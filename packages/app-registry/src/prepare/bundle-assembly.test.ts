import { expect, test } from 'vite-plus/test';
import { BundleAssembly } from './bundle-assembly.ts';

const bytes = (...values: number[]) => new Uint8Array(values);

test('puts files in their places, whatever order they arrive in, and returns each bundle with its last file', () => {
  const first = [
    { sha256: 'a', size: 2 },
    { sha256: 'b', size: 1 },
  ];
  const second = [
    { sha256: 'c', size: 1 },
    { sha256: 'd', size: 3 },
  ];
  const assembly = new BundleAssembly([first, second]);
  expect(assembly.add('b', bytes(3))).toBeUndefined();
  expect(assembly.add('d', bytes(5, 6, 7))).toBeUndefined();
  expect(assembly.add('a', bytes(1, 2))).toEqual({
    files: first,
    bytes: bytes(1, 2, 3),
    offsets: new Map([
      ['a', 0],
      ['b', 2],
    ]),
  });
  expect(assembly.add('c', bytes(4))?.bytes).toEqual(bytes(4, 5, 6, 7));
});

test('takes no file of no bundle', () => {
  const assembly = new BundleAssembly([[{ sha256: 'a', size: 1 }]]);
  expect(assembly.has('a')).toBe(true);
  expect(assembly.has('z')).toBe(false);
  expect(assembly.add('z', bytes(1))).toBeUndefined();
});
