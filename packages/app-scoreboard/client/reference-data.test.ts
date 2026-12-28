import { test, expect } from 'vite-plus/test';
import init from 'sql.js';
import { readReferenceScores } from './reference-data.ts';
test('LR2 records use the best EX per MD5 and exclude course rows', async () => {
  const SQL = await init();
  const db = new SQL.Database();
  try {
    db.run('create table score(hash text,perfect integer,great integer)');
    const hash = 'a'.repeat(32);
    db.run('insert into score values (?,2,1),(?,1,1),(?,9,9)', [hash, hash.toUpperCase(), hash + hash]);
    expect(readReferenceScores(db)).toEqual([{ source: 'LR2', hash, exScore: 5 }]);
  } finally {
    db.close();
  }
});
test('beatoraja sums early and late hits and ignores invalid SHA-256 values', async () => {
  const SQL = await init();
  const db = new SQL.Database();
  try {
    db.run('create table score(sha256 text,epg integer,lpg integer,egr integer,lgr integer)');
    const hash = 'b'.repeat(64);
    db.run('insert into score values (?,2,1,3,4),(?,9,9,9,9)', [hash, '!'.repeat(64)]);
    expect(readReferenceScores(db)).toEqual([{ source: 'beatoraja', hash, exScore: 13 }]);
  } finally {
    db.close();
  }
});
test('an unrelated database is rejected', async () => {
  const SQL = await init();
  const db = new SQL.Database();
  try {
    expect(() => readReferenceScores(db)).toThrow();
  } finally {
    db.close();
  }
});
