import { describe, expect, test } from 'vite-plus/test';
import { migratedShape, parseDatabaseNotes, type Migration } from './migrations.ts';
import { breakingChanges, vouchedChanges } from './running-code.ts';

const FIRST: Migration = {
  name: '0000_initial.sql',
  sql: `create table releases (id text primary key, title text, state text not null default 'draft', revision integer not null);
        create table legacy (id text primary key);`,
};
const items = (sql: string, retired: readonly string[] = []) =>
  breakingChanges(migratedShape([FIRST]), migratedShape([FIRST, { name: '0001_next.sql', sql }]), new Set(retired)).map(
    ({ item, problem }) => `${item} ${problem}`,
  );

describe('breakingChanges', () => {
  test('lets a migration add tables, and columns an insert may leave out', () => {
    expect(
      items(`create table notes (id text primary key, body text not null);
             alter table releases add column held_at integer;
             alter table releases add column visibility text not null default 'public';`),
    ).toEqual([]);
  });

  test('finds what the running code reads and no longer finds', () => {
    expect(items('drop table legacy; alter table releases drop column title;')).toEqual([
      'legacy is dropped or renamed',
      'releases.title is dropped or renamed',
    ]);
    expect(items('alter table releases rename column title to name;')).toEqual([
      'releases.title is dropped or renamed',
    ]);
    expect(items('alter table legacy rename to old;')).toEqual(['legacy is dropped or renamed']);
  });

  test('finds what the running code writes and the table no longer takes', () => {
    // SQLite changes a column's constraints by making the table again, which leaves the names as they were.
    const again = (columns: string) =>
      items(`create table __new_releases (${columns});
             drop table releases;
             alter table __new_releases rename to releases;`);
    expect(
      again(`id text primary key, title text, state text not null default 'draft', revision integer not null`),
    ).toEqual([]);
    expect(again('id text primary key, title text not null, state text not null, revision text not null')).toEqual([
      'releases.revision changes from integer to text',
      'releases.state loses its default',
      'releases.title may no longer be null',
    ]);
    expect(
      again(
        `id text primary key, title text, state text not null default 'draft', revision integer not null, kind text not null`,
      ),
    ).toEqual(['releases.kind is new and has no default, so an insert without it fails']);
  });

  test('lets what is retired go', () => {
    expect(items('drop table legacy; alter table releases drop column title;', ['legacy', 'releases.title'])).toEqual(
      [],
    );
  });
});

test('vouchedChanges reads the comments of the migrations', () => {
  const sql = `-- running code may lose: legacy\n-- running code may lose: releases.title (no query names it)\ndrop table legacy;`;
  expect([...vouchedChanges([FIRST, { name: '0001_next.sql', sql }])]).toEqual(['legacy', 'releases.title']);
});

test('migratedShape names the migration that fails', () => {
  expect(() => migratedShape([FIRST, { name: '0001_next.sql', sql: 'drop table missing;' }])).toThrow(
    /^0001_next\.sql: no such table/,
  );
});

test('parseDatabaseNotes refuses a key it does not know', () => {
  expect(parseDatabaseNotes('{ "retired": ["legacy"] }')).toEqual({ retired: ['legacy'], rawOnly: [] });
  expect(() => parseDatabaseNotes('{ "retierd": ["legacy"] }')).toThrow('unknown retierd');
});
