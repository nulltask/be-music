import type { Database } from 'sql.js';

export interface ReferenceScore {
  hash: string;
  exScore: number;
  source: 'LR2' | 'beatoraja';
}

/** Read fixed columns only. Course hashes and score rows without a file hash cannot match a chart. */
export function readReferenceScores(db: Database): ReferenceScore[] {
  db.run('pragma trusted_schema=off; pragma query_only=on');
  const columns = new Set(db.exec("pragma table_info('score')")[0]?.values.map((row) => String(row[1]).toLowerCase()));
  const lr2 = columns.has('hash');
  const source = lr2 ? 'LR2' : 'beatoraja';
  const hashColumn = lr2 ? 'hash' : 'sha256';
  const points = lr2 ? '2*perfect+great' : '2*(epg+lpg)+egr+lgr';
  const length = lr2 ? 32 : 64;
  const rows =
    db.exec(`select lower(${hashColumn}),max(${points}) from score
 where length(${hashColumn})=${length} group by lower(${hashColumn}) limit 100001`)[0]?.values ?? [];
  if (rows.length > 100000) throw new Error('too many scores');
  const scores: ReferenceScore[] = [];
  for (const [hash, exScore] of rows) {
    if (
      typeof hash === 'string' &&
      /^[a-f0-9]+$/.test(hash) &&
      typeof exScore === 'number' &&
      Number.isSafeInteger(exScore) &&
      exScore >= 0
    )
      scores.push({ hash, exScore, source });
  }
  if (!scores.length) throw new Error('no chart scores');
  return scores;
}
