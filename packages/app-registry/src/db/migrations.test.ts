import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';

const MIGRATIONS_DIR = join(import.meta.dirname, '../..', 'migrations');

/** A migration's statements as one batch, which is one transaction, as `cf d1 migrations apply` runs a file. */
async function applyMigration(db: D1Database, file: string): Promise<void> {
  const text = await readFile(join(MIGRATIONS_DIR, file), 'utf8');
  const statements = text.split('--> statement-breakpoint').filter((statement) => statement.trim().length > 0);
  await db.batch(statements.map((statement) => db.prepare(statement)));
}

describe('0003_rename_organization_to_team', () => {
  let mf: Miniflare;
  let db: D1Database;

  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        modules: true,
        script: 'export default {}',
        compatibilityDate: '2026-10-01',
        d1Databases: ['DB'],
      }),
    );
    db = (await mf.getD1Database('DB')) as unknown as D1Database;
    const files = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort();
    for (const file of files.filter((name) => name < '0003')) await applyMigration(db, file);
  });

  afterAll(async () => {
    await mf.dispose();
  });

  test('keeps every row, with the kinds renamed and the cached catalogs dropped', async () => {
    await db.batch(
      [
        `insert into publishers (id, kind, slug, display_name, created_at, updated_at) values
           ('p-artist', 'artist', 'alice', 'Alice', 1, 1), ('p-org', 'organization', 'crew', 'Crew', 2, 2)`,
        `insert into artists (publisher_id, account_sub) values ('p-artist', 'sub-alice')`,
        `insert into organizations (publisher_id, created_by_account_sub, created_at) values ('p-org', 'sub-alice', 2)`,
        `insert into organization_members (organization_id, account_sub, role, joined_at)
           values ('p-org', 'sub-alice', 'owner', 2), ('p-org', 'sub-bob', 'editor', 3)`,
        `insert into organization_invitations
           (id, organization_id, invitee_account_sub, role, token_hash, invited_by_account_sub, created_at, expires_at)
           values ('i-1', 'p-org', 'sub-carol', 'admin', 'hash', 'sub-alice', 4, 5)`,
        `insert into subscriptions (account_sub, target_kind, target_id, created_at)
           values ('sub-bob', 'organization', 'p-org', 6), ('sub-bob', 'artist', 'p-artist', 7),
                  ('sub-bob', 'compilation', 'pack', 8), ('sub-bob', 'track', 'music', 9)`,
        `insert into catalog_generations (target_kind, target_id, generation, snapshot_key, updated_at) values
           ('organization', 'p-org', 3, 'catalogs/a', 8), ('bemuse-organization', 'p-org', 1, 'catalogs/b', 8),
           ('artist', 'p-artist', 2, null, 8)`,
      ].map((statement) => db.prepare(statement)),
    );

    await applyMigration(db, '0003_rename_organization_to_team.sql');

    const all = async (sql: string) => (await db.prepare(sql).all()).results;
    expect(await all('select id, kind, slug from publishers order by id')).toEqual([
      { id: 'p-artist', kind: 'artist', slug: 'alice' },
      { id: 'p-org', kind: 'team', slug: 'crew' },
    ]);
    expect(await all('select * from teams')).toEqual([
      { publisher_id: 'p-org', created_by_account_sub: 'sub-alice', created_at: 2 },
    ]);
    expect(await all('select team_id, account_sub, role from team_members order by account_sub')).toEqual([
      { team_id: 'p-org', account_sub: 'sub-alice', role: 'owner' },
      { team_id: 'p-org', account_sub: 'sub-bob', role: 'editor' },
    ]);
    expect(await all('select id, team_id, role, status from team_invitations')).toEqual([
      { id: 'i-1', team_id: 'p-org', role: 'admin', status: 'pending' },
    ]);
    expect(await all('select target_kind, target_id from subscriptions order by target_kind')).toEqual([
      { target_kind: 'artist', target_id: 'p-artist' },
      { target_kind: 'compilation', target_id: 'pack' },
      { target_kind: 'team', target_id: 'p-org' },
      { target_kind: 'track', target_id: 'music' },
    ]);
    expect(
      await all('select target_kind, generation, snapshot_key from catalog_generations order by target_kind'),
    ).toEqual([
      { target_kind: 'artist', generation: 3, snapshot_key: null },
      { target_kind: 'bemuse-team', generation: 2, snapshot_key: null },
      { target_kind: 'team', generation: 4, snapshot_key: null },
    ]);
    expect(await all(`select name from sqlite_master where name like '%organization%'`)).toEqual([]);
    expect(await all('pragma foreign_key_check')).toEqual([]);
    await expect(
      db
        .prepare(`insert into publishers (id, kind, slug, display_name, created_at, updated_at)
                  values ('p-x', 'organization', 'x', 'X', 1, 1)`)
        .run(),
    ).rejects.toThrow();
    await expect(
      db
        .prepare(`insert into team_members (team_id, account_sub, role, joined_at) values ('nobody', 's', 'owner', 1)`)
        .run(),
    ).rejects.toThrow();

    const later = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql') && name >= '0004').sort();
    for (const file of later) await applyMigration(db, file);
    expect(
      await all(
        "select target_kind, target_id, created_at from subscriptions where account_sub = 'sub-bob' order by created_at",
      ),
    ).toEqual([
      { target_kind: 'team', target_id: 'p-org', created_at: 6 },
      { target_kind: 'artist', target_id: 'p-artist', created_at: 7 },
      { target_kind: 'package', target_id: 'pack', created_at: 8 },
      { target_kind: 'track', target_id: 'music', created_at: 9 },
    ]);
    expect(await all('pragma foreign_key_check')).toEqual([]);
  });
});

describe('0009_rename_compilation_to_package', () => {
  let mf: Miniflare;
  let db: D1Database;

  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        modules: true,
        script: 'export default {}',
        compatibilityDate: '2026-10-01',
        d1Databases: ['DB'],
      }),
    );
    db = (await mf.getD1Database('DB')) as unknown as D1Database;
    const files = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort();
    for (const file of files.filter((name) => name < '0009')) await applyMigration(db, file);
  });

  afterAll(async () => {
    await mf.dispose();
  });

  // The drafts table is made again: the rows that refer to it (a job here) must still find their draft when the
  // migration commits, or D1 rolls it back.
  test('keeps the drafts the other tables refer to, with their Compilation as their Package', async () => {
    await db.batch(
      [
        `insert into publishers (id, kind, slug, display_name, created_at, updated_at)
           values ('p-artist', 'artist', 'alice', 'Alice', 1, 1)`,
        `insert into compilations (id, owner_publisher_id, slug, title, visibility, search_text, created_at, updated_at)
           values ('c-1', 'p-artist', 'best', 'Best', 'public', 'best', 1, 1)`,
        `insert into drafts (id, publisher_id, compilation_id, created_by_account_sub, created_at, updated_at)
           values ('d-1', 'p-artist', 'c-1', 'sub-alice', 2, 2), ('d-2', 'p-artist', null, 'sub-alice', 3, 3)`,
        `insert into jobs (id, draft_id, generation, kind, created_at, updated_at)
           values ('j-1', 'd-1', 1, 'scan', 4, 4), ('j-2', 'd-2', 1, 'prepare', 5, 5)`,
      ].map((statement) => db.prepare(statement)),
    );

    await applyMigration(db, '0009_rename_compilation_to_package.sql');

    const all = async (sql: string) => (await db.prepare(sql).all()).results;
    expect(await all('select id, package_id from drafts order by id')).toEqual([
      { id: 'd-1', package_id: 'c-1' },
      { id: 'd-2', package_id: null },
    ]);
    expect(await all('select id, slug from packages')).toEqual([{ id: 'c-1', slug: 'best' }]);
    expect(await all('select id, draft_id from jobs order by id')).toEqual([
      { id: 'j-1', draft_id: 'd-1' },
      { id: 'j-2', draft_id: 'd-2' },
    ]);
    expect(await all('pragma foreign_key_check')).toEqual([]);
  });
});

describe('0017_search_fts', () => {
  let mf: Miniflare;
  let db: D1Database;

  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        modules: true,
        script: 'export default {}',
        compatibilityDate: '2026-10-01',
        d1Databases: ['DB'],
      }),
    );
    db = (await mf.getD1Database('DB')) as unknown as D1Database;
    const files = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort();
    for (const file of files.filter((name) => name < '0017')) await applyMigration(db, file);
  });

  afterAll(async () => {
    await mf.dispose();
  });

  const found = async (text: string) =>
    (
      await db
        .prepare(`select id from tracks_search where tracks_search match ? order by id`)
        .bind(`search_text : "${text}"`)
        .all<{ id: string }>()
    ).results.map((row) => row.id);

  test('indexes the tracks already stored, and keeps the index in step with later changes', async () => {
    await db.batch(
      [
        `insert into publishers (id, kind, slug, display_name, created_at, updated_at)
           values ('p-artist', 'artist', 'alice', 'Alice', 1, 1)`,
        `insert into tracks (id, publisher_id, title, artist, search_text, created_at)
           values ('t-old', 'p-artist', 'Starlight', 'Alice', 'starlight alice', 1)`,
      ].map((statement) => db.prepare(statement)),
    );

    await applyMigration(db, '0017_search_fts.sql');

    expect(await found('light')).toEqual(['t-old']);
    await db
      .prepare(
        `insert into tracks (id, publisher_id, title, artist, search_text, created_at)
         values ('t-new', 'p-artist', '白い夜', 'Alice', '白い夜 alice', 2)`,
      )
      .run();
    expect(await found('白い夜')).toEqual(['t-new']);
    expect(await found('alice')).toEqual(['t-new', 't-old']);
    await db.prepare(`update tracks set search_text = 'moonlight alice' where id = 't-old'`).run();
    expect(await found('starlight')).toEqual([]);
    expect(await found('moonlight')).toEqual(['t-old']);
    await db.prepare(`delete from tracks where id = 't-new'`).run();
    expect(await found('alice')).toEqual(['t-old']);
    // The IDs are indexed to find a row again, but a search of the text does not match them.
    expect(await found('t-old')).toEqual([]);
  });
});

describe('0018_visibility_private', () => {
  let mf: Miniflare;
  let db: D1Database;

  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        modules: true,
        script: 'export default {}',
        compatibilityDate: '2026-10-01',
        d1Databases: ['DB'],
      }),
    );
    db = (await mf.getD1Database('DB')) as unknown as D1Database;
    const files = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort();
    for (const file of files.filter((name) => name < '0018')) await applyMigration(db, file);
  });

  afterAll(async () => {
    await mf.dispose();
  });

  const found = async (table: string, text: string) =>
    (
      await db
        .prepare(`select id from ${table}_search where ${table}_search match ? order by id`)
        .bind(`search_text : "${text}"`)
        .all<{ id: string }>()
    ).results.map((row) => row.id);

  test('lets Packages, Courses and tables be private, keeping their rows, references and search', async () => {
    await db.batch(
      [
        `insert into publishers (id, kind, slug, display_name, created_at, updated_at)
           values ('p-artist', 'artist', 'alice', 'Alice', 1, 1)`,
        `insert into packages (id, owner_publisher_id, slug, title, visibility, search_text, created_at, updated_at)
           values ('pk-starter', 'p-artist', 'pack', 'Pack', 'public', 'starter pack', 1, 1)`,
        `insert into package_editions (id, package_id, revision, title, digest, published_by_account_sub, published_at)
           values ('ed', 'pk-starter', 1, 'Pack', 'd', 'sub', 1)`,
        `insert into courses (id, owner_publisher_id, slug, name, kind, visibility, search_text, created_at, updated_at)
           values ('co-dan', 'p-artist', 'dan', 'Dan', 'grade', 'unlisted', 'first dan', 1, 1)`,
        `insert into difficulty_tables (id, owner_publisher_id, slug, name, symbol, visibility, search_text,
             created_at, updated_at)
           values ('tb-insane', 'p-artist', 'insane', 'Insane', '★', 'public', 'insane table', 1, 1)`,
      ].map((statement) => db.prepare(statement)),
    );

    await applyMigration(db, '0018_visibility_private.sql');

    for (const table of ['packages', 'courses', 'difficulty_tables']) {
      await db.prepare(`update ${table} set visibility = 'private'`).run();
      await expect(db.prepare(`update ${table} set visibility = 'secret'`).run()).rejects.toThrow();
    }
    expect(await db.prepare(`select package_id from package_editions`).first('package_id')).toBe('pk-starter');
    expect(await found('packages', 'starter')).toEqual(['pk-starter']);
    expect(await found('courses', 'dan')).toEqual(['co-dan']);
    expect(await found('difficulty_tables', 'insane')).toEqual(['tb-insane']);
    // The search triggers are back.
    await db.prepare(`update packages set search_text = 'beginner pack' where id = 'pk-starter'`).run();
    expect(await found('packages', 'starter')).toEqual([]);
    expect(await found('packages', 'beginner')).toEqual(['pk-starter']);
    await db.prepare(`delete from difficulty_tables where id = 'tb-insane'`).run();
    expect(await found('difficulty_tables', 'insane')).toEqual([]);
  });
});

describe('0022_report_impersonation', () => {
  test('lets a report name impersonation, keeping the reports filed before', async () => {
    const mf = new Miniflare(
      convertV4MiniflareOptions({
        modules: true,
        script: 'export default {}',
        compatibilityDate: '2026-10-01',
        d1Databases: ['DB'],
      }),
    );
    try {
      const db = (await mf.getD1Database('DB')) as unknown as D1Database;
      const files = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort();
      for (const file of files.filter((name) => name < '0022')) await applyMigration(db, file);
      const file = (id: string, category: string) =>
        db
          .prepare(
            `insert into reports (id, release_id, reporter_sub, category, status, evidence_key, created_at)
             values (?, 'release', 'sub-ann', ?, 'open', 'reports/x.json', 5)`,
          )
          .bind(id, category);
      await db.batch(
        [
          `insert into publishers (id, kind, slug, display_name, created_at, updated_at)
             values ('p-artist', 'artist', 'alice', 'Alice', 1, 1)`,
          `insert into tracks (id, publisher_id, title, artist, search_text, created_at)
             values ('t', 'p-artist', 'Title', 'Alice', 'title', 1)`,
          `insert into distributions (id, track_id, publisher_id, created_at) values ('d', 't', 'p-artist', 1)`,
          `insert into drafts (id, publisher_id, distribution_id, created_by_account_sub, created_at, updated_at)
             values ('draft', 'p-artist', 'd', 'sub-alice', 1, 1)`,
          `insert into releases (id, distribution_id, draft_id, revision, manifest_key, manifest_digest, visibility,
               rights_json, published_at)
             values ('release', 'd', 'draft', 1, 'manifest', 'digest', 'public', '{}', 1)`,
        ].map((statement) => db.prepare(statement)),
      );
      await file('old', 'rights').run();
      await expect(file('early', 'impersonation').run()).rejects.toThrow();
      const before = await db.prepare('select * from reports').all();

      await applyMigration(db, '0022_report_impersonation.sql');

      expect((await db.prepare('select * from reports').all()).results).toEqual(before.results);
      await file('new', 'impersonation').run();
      await expect(file('bad', 'spam').run()).rejects.toThrow();
      await expect(db.prepare(`update reports set status = 'lost'`).run()).rejects.toThrow();
      expect((await db.prepare('pragma foreign_key_check').all()).results).toEqual([]);
      const indexes = await db
        .prepare(
          `select name from sqlite_master where tbl_name = 'reports' and type = 'index' and name like 'reports_%' order by name`,
        )
        .all<{ name: string }>();
      expect(indexes.results.map((row) => row.name)).toEqual(['reports_release_idx', 'reports_status_idx']);
    } finally {
      await mf.dispose();
    }
  });
});

test('resumes from a restored legacy subscription snapshot and compares all account targets through 0021', async () => {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {}',
      compatibilityDate: '2026-10-01',
      d1Databases: ['DB'],
    }),
  );
  try {
    const db = (await mf.getD1Database('DB')) as unknown as D1Database;
    const files = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql') && name < '0022').sort();
    for (const file of files.filter((name) => name < '0003')) await applyMigration(db, file);
    // Repeat each target in different accounts. A count alone cannot detect a change of owner.
    await db
      .prepare(`with recursive n(i) as (select 0 union all select i+1 from n where i<9999)
      insert into subscriptions(account_sub,target_kind,target_id,created_at)
      select printf('user-%d',i/100), case i%4 when 0 then 'artist' when 1 then 'organization' when 2 then 'compilation' else 'track' end,
        printf('target-%d',i%100),1000+i from n`)
      .run();
    await db.prepare('create table legacy_snapshot as select * from subscriptions').run();
    await db.batch([
      db.prepare('delete from subscriptions'),
      db.prepare('insert into subscriptions select * from legacy_snapshot'),
    ]);
    await db.prepare('create table checkpoints (name text primary key)').run();
    const pending = files.filter((name) => name >= '0003');
    async function resume(failAt?: string) {
      const applied = new Set(
        (await db.prepare('select name from checkpoints').all<{ name: string }>()).results.map((row) => row.name),
      );
      let count = 0;
      for (const file of pending) {
        if (applied.has(file)) continue;
        const sql = await readFile(join(MIGRATIONS_DIR, file), 'utf8');
        const batch = sql
          .split('--> statement-breakpoint')
          .filter((item) => item.trim())
          .map((item) => db.prepare(item));
        batch.push(db.prepare('insert into checkpoints values (?)').bind(file));
        // An interrupted migration must roll back the schema change and its checkpoint together.
        if (file === failAt) batch.push(db.prepare('insert into checkpoints values (?)').bind(file));
        await db.batch(batch);
        count++;
      }
      return count;
    }
    const failAt = pending.find((name) => name.startsWith('0019'))!;
    await expect(resume(failAt)).rejects.toThrow();
    expect(await db.prepare('select count(*) n from subscriptions').first('n')).toBe(10000);
    expect(await resume()).toBe(pending.length - pending.indexOf(failAt));
    expect(await resume()).toBe(0);
    const shadow = `select account_sub,case target_kind when 'organization' then 'team' when 'compilation' then 'package' else target_kind end,target_id,created_at from legacy_snapshot`;
    const live = 'select account_sub,target_kind,target_id,created_at from subscriptions';
    for (const diff of [shadow + ' except ' + live, live + ' except ' + shadow]) {
      expect(await db.prepare('select count(*) n from (' + diff + ')').first('n')).toBe(0);
    }
    expect((await db.prepare('pragma foreign_key_check').all()).results).toEqual([]);
  } finally {
    await mf.dispose();
  }
}, 30000);

describe('0030_open_invitations', () => {
  let mf: Miniflare;
  let db: D1Database;

  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        modules: true,
        script: 'export default {}',
        compatibilityDate: '2026-10-01',
        d1Databases: ['DB'],
      }),
    );
    db = (await mf.getD1Database('DB')) as unknown as D1Database;
    const files = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort();
    for (const file of files.filter((name) => name < '0030')) await applyMigration(db, file);
  });

  afterAll(async () => {
    await mf.dispose();
  });

  test('keeps the invitations, and takes one without an invitee', async () => {
    await db.batch(
      [
        `insert into publishers (id, kind, slug, display_name, created_at, updated_at)
           values ('p-team', 'team', 'crew', 'Crew', 1, 1)`,
        `insert into teams (publisher_id, created_by_account_sub, created_at) values ('p-team', 'sub-alice', 1)`,
        `insert into team_invitations
           (id, team_id, invitee_account_sub, role, token_hash, invited_by_account_sub, created_at, expires_at, status)
           values ('i-1', 'p-team', 'sub-bob', 'admin', 'hash', 'sub-alice', 2, 3, 'accepted')`,
      ].map((statement) => db.prepare(statement)),
    );

    await applyMigration(db, '0030_open_invitations.sql');

    const insert = (id: string, status: string) =>
      db
        .prepare(
          `insert into team_invitations
             (id, team_id, role, token_hash, invited_by_account_sub, created_at, expires_at, status)
             values (?, 'p-team', 'editor', 'hash', 'sub-alice', 4, 5, ?)`,
        )
        .bind(id, status)
        .run();
    await insert('i-2', 'pending');
    await expect(insert('i-3', 'unknown')).rejects.toThrow();
    const rows = await db
      .prepare('select id, invitee_account_sub, role, token_hash, expires_at, status from team_invitations order by id')
      .all();
    expect(rows.results).toEqual([
      {
        id: 'i-1',
        invitee_account_sub: 'sub-bob',
        role: 'admin',
        token_hash: 'hash',
        expires_at: 3,
        status: 'accepted',
      },
      { id: 'i-2', invitee_account_sub: null, role: 'editor', token_hash: 'hash', expires_at: 5, status: 'pending' },
    ]);
    expect((await db.prepare('pragma foreign_key_check').all()).results).toEqual([]);
  });
});

describe('0034_release_files_modified', () => {
  let mf: Miniflare;
  let db: D1Database;

  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        modules: true,
        script: 'export default {}',
        compatibilityDate: '2026-10-01',
        d1Databases: ['DB'],
      }),
    );
    db = (await mf.getD1Database('DB')) as unknown as D1Database;
    const files = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort();
    for (const file of files.filter((name) => name < '0034')) await applyMigration(db, file);
  });

  afterAll(async () => {
    await mf.dispose();
  });

  test('dates the published Releases by the newest of their chart files', async () => {
    const releases = [
      { id: 'dated', chart: '2008-05-01T21:30:12+09:00' },
      { id: 'undated', chart: null },
      { id: 'zero', chart: '1970-01-01T00:00:00+00:00' },
    ];
    const publishedAt = Date.parse('2027-01-01T00:00:00Z');
    await db.batch(
      [
        `insert into publishers (id, kind, slug, display_name, created_at, updated_at)
           values ('p', 'artist', 'ann', 'Ann', 1, 1)`,
        ...releases.flatMap(({ id, chart }) => [
          `insert into tracks (id, publisher_id, title, artist, search_text, created_at)
             values ('t-${id}', 'p', 'T', 'A', 't', 1)`,
          `insert into distributions (id, track_id, publisher_id, next_revision, created_at)
             values ('d-${id}', 't-${id}', 'p', 2, 1)`,
          `insert into drafts (id, publisher_id, distribution_id, created_by_account_sub, state, config_json, created_at, updated_at)
             values ('D-${id}', 'p', 'd-${id}', 'ann', 'PUBLISHED', '{}', 1, 1)`,
          `insert into releases (id, distribution_id, draft_id, revision, manifest_key, manifest_digest, visibility, rights_json, published_at)
             values ('${id}', 'd-${id}', 'D-${id}', 1, 'm', 'm', 'public', '{}', ${publishedAt})`,
          `insert into charts (id, track_id, owner_publisher_id, logical_label) values ('c-${id}', 't-${id}', 'p', 'a')`,
          `insert into chart_revisions (id, chart_id, sha256, md5, chart_fingerprint, format, metadata_json)
             values ('cr-${id}', 'c-${id}', 's-${id}', 'm', 'f', 'bms', '{}')`,
          `insert into release_charts (release_id, chart_revision_id, source_path) values ('${id}', 'cr-${id}', 'a.bms')`,
          ...Object.entries({ 'a.bms': chart, 'kick.wav': '2020-01-01T00:00:00+00:00' }).flatMap(([path, date]) => [
            `insert into upload_sessions (id, draft_id, path, path_key, r2_key, upload_id, expected_size, modified_at, state, created_by_account_sub, created_at, expires_at)
               values ('${id}-${path}', 'D-${id}', '${path}', '${path}', '${id}-${path}', '', 1, ${date === null ? 'null' : `'${date}'`}, 'completed', 'ann', 1, 1)`,
            `insert into upload_inventory (draft_id, generation, path, session_id, expected_size)
               values ('D-${id}', 1, '${path}', '${id}-${path}', 1)`,
          ]),
        ]),
      ].map((statement) => db.prepare(statement)),
    );

    await applyMigration(db, '0034_release_files_modified.sql');

    const rows = await db.prepare('select id, files_modified_at from releases order by id').all();
    expect(rows.results).toEqual([
      { id: 'dated', files_modified_at: Date.parse('2008-05-01T12:30:12Z') },
      { id: 'undated', files_modified_at: null },
      { id: 'zero', files_modified_at: null },
    ]);
  });
});

describe('0035_track_search_subtitles', () => {
  let mf: Miniflare;
  let db: D1Database;

  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        modules: true,
        script: 'export default {}',
        compatibilityDate: '2026-10-01',
        d1Databases: ['DB'],
      }),
    );
    db = (await mf.getD1Database('DB')) as unknown as D1Database;
    const files = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort();
    for (const file of files.filter((name) => name < '0035')) await applyMigration(db, file);
  });

  afterAll(async () => {
    await mf.dispose();
  });

  test("adds the subtitles of each track's latest charts to its search text, but not an add-on's", async () => {
    // Every Release is of the track `t`; `old` is an earlier revision and `add` an add-on.
    const releases = [
      { id: 'old', distribution: 'main', addOn: 'null', subtitles: ['[BEGINNER]'] },
      { id: 'new', distribution: 'main', addOn: 'null', subtitles: ['[ANOTHER]', '[ANOTHER]', ' ', null, '-夜-'] },
      { id: 'add', distribution: 'extra', addOn: "'new'", subtitles: ['[INSANE]'] },
    ];
    await db.batch(
      [
        `insert into publishers (id, kind, slug, display_name, created_at, updated_at)
           values ('p', 'artist', 'ann', 'Ann', 1, 1)`,
        ...['t', 'bare'].map(
          (id) => `insert into tracks (id, publisher_id, title, artist, search_text, created_at)
             values ('${id}', 'p', 'T', 'A', '${id} a', 1)`,
        ),
        ...['main', 'extra'].map(
          (id) => `insert into distributions (id, track_id, publisher_id, next_revision, created_at)
             values ('${id}', 't', 'p', 2, 1)`,
        ),
        ...releases.flatMap(({ id, distribution, addOn, subtitles }, revision) => [
          `insert into drafts (id, publisher_id, distribution_id, add_on_release_id, created_by_account_sub, state, config_json, created_at, updated_at)
             values ('D-${id}', 'p', '${distribution}', ${addOn}, 'ann', 'PUBLISHED', '{}', 1, 1)`,
          `insert into releases (id, distribution_id, draft_id, revision, manifest_key, manifest_digest, visibility, rights_json, published_at)
             values ('${id}', '${distribution}', 'D-${id}', ${revision + 1}, 'm', 'm', 'public', '{}', 1)`,
          ...subtitles.flatMap((subtitle, n) => [
            `insert into charts (id, track_id, owner_publisher_id, logical_label) values ('c-${id}-${n}', 't', 'p', 'a')`,
            `insert into chart_revisions (id, chart_id, sha256, md5, chart_fingerprint, format, metadata_json)
               values ('cr-${id}-${n}', 'c-${id}-${n}', 's-${id}-${n}', 'm', 'f', 'bms', '${JSON.stringify(subtitle === null ? {} : { subtitle })}')`,
            `insert into release_charts (release_id, chart_revision_id, source_path)
               values ('${id}', 'cr-${id}-${n}', '${n}.bms')`,
          ]),
        ]),
        `update distributions set current_release_id = case id when 'main' then 'new' else 'add' end`,
      ].map((statement) => db.prepare(statement)),
    );

    await applyMigration(db, '0035_track_search_subtitles.sql');

    const texts = await db.prepare('select search_text from tracks order by id').all<{ search_text: string }>();
    const [bare, track] = texts.results.map((row) => row.search_text);
    expect(bare).toBe('bare a');
    expect(track!.split(' ').sort()).toEqual(['-夜-', '[another]', 'a', 't']);
    const found = await db
      .prepare(`select id from tracks_search where tracks_search match 'search_text : "another"'`)
      .all();
    expect(found.results).toEqual([{ id: 't' }]);
  });
});
