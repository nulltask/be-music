import { it, expect } from 'vite-plus/test';
import { editorDragItem, readRows, writeRows } from './editor.ts';

it('preserves optional chart fields, titles and trophy names when editing rows', () => {
  const hash = 'a'.repeat(32);
  for (const [kind, value] of [
    ['entries', '5\t' + hash + '\t\tMy track\t\t\t\tNotes'],
    ['links', 'https://example.org\nhttps://example.org/a'],
    ['stages', hash + ' My track'],
    ['trophies', 'Gold medal 2.5 95'],
    ['courseIds', 'one\ntwo'],
  ] as const) {
    expect(writeRows(kind, readRows(kind, value)).trim()).toBe(value);
  }
  expect(readRows('stages', 'b'.repeat(64) + ' Song')).toEqual([['', 'b'.repeat(64), 'Song']]);
  expect(
    writeRows('entries', [
      ['5', hash, '', 'Title'],
      ['', ''],
    ]),
  ).toBe('5\t' + hash + '\t\tTitle');
});

it('identifies the dragged item by its current fields, including unsaved values', () => {
  expect(editorDragItem('entries', ['5', 'hash', '', 'New title', 'Artist'], 'Charts')).toEqual({
    title: 'New title',
    detail: '5 · Artist · hash',
  });
  expect(editorDragItem('stages', ['', 'sha', 'Title'], 'Stages')).toEqual({ title: 'Title', detail: 'sha' });
  expect(editorDragItem('trophies', ['Gold', '5', '80'], 'Trophies')).toEqual({ title: 'Gold', detail: '5% · 80%' });
  expect(editorDragItem('links', ['https://example.org'], 'Links').title).toBe('https://example.org');
  expect(editorDragItem('courseIds', ['id'], 'Courses', 'Selected course')).toEqual({
    title: 'Selected course',
    detail: 'id',
  });
  expect(editorDragItem('stages', [], 'Stages').title).toBe('Stages');
});
