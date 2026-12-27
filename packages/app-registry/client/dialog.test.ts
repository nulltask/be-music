import { expect, test, vi } from 'vite-plus/test';
import { openDialogOfFragment } from './dialog.ts';

test('a fragment that is not an escaped name opens nothing and lets the page go on', () => {
  const asked: string[] = [];
  const root = { getElementById: (id: string) => (asked.push(id), null) } as unknown as Document;
  const open = (hash: string) => openDialogOfFragment(root, { hash } as Location, {} as History);
  vi.stubGlobal('HTMLDialogElement', class {});
  try {
    open('#%');
    open('');
    expect(asked).toEqual([]);
    open('#new%2Dpackage-dialog');
    expect(asked).toEqual(['new-package-dialog']);
  } finally {
    vi.unstubAllGlobals();
  }
});
