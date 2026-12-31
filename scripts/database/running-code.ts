import type { DatabaseShape, Migration } from './migrations.ts';

/** What a migration takes from the code that runs while it is applied. */
export interface BreakingChange {
  /** `table`, or `table.column`. */
  item: string;
  problem: string;
}

/**
 * What the code that runs on `running` can no longer do on `next`: read a table or a column that is gone, or write a
 * row as it did. `retired` names the columns and tables that code no longer uses, which may go.
 *
 * Constraints other than `not null` are not compared: a narrower `check`, a new unique index or a trigger may still
 * refuse what the running code writes.
 */
export function breakingChanges(
  running: DatabaseShape,
  next: DatabaseShape,
  retired: ReadonlySet<string>,
): BreakingChange[] {
  const changes: BreakingChange[] = [];
  for (const [table, columns] of running) {
    if (retired.has(table)) continue;
    const kept = next.get(table);
    if (kept === undefined) {
      changes.push({ item: table, problem: 'is dropped or renamed' });
      continue;
    }
    const report = (column: string, problem: string) => changes.push({ item: `${table}.${column}`, problem });
    for (const [name, column] of columns) {
      if (retired.has(`${table}.${name}`)) continue;
      const after = kept.get(name);
      if (after === undefined) report(name, 'is dropped or renamed');
      else if (after.type !== column.type) report(name, `changes from ${column.type} to ${after.type}`);
      else if (after.notNull && !column.notNull) report(name, 'may no longer be null');
      else if (!after.optional && column.optional) report(name, 'loses its default');
    }
    for (const [name, column] of kept)
      if (!columns.has(name) && !column.optional)
        report(name, 'is new and has no default, so an insert without it fails');
  }
  return changes.sort((left, right) => (left.item < right.item ? -1 : 1));
}

/**
 * The changes a migration vouches for, with a comment `-- running code may lose: table.column` in its file: the running
 * code declares the table or column and never asks for it, or may fail until the new code is out.
 */
export function vouchedChanges(migrations: readonly Migration[]): Set<string> {
  return new Set(
    migrations.flatMap(({ sql }) =>
      [...sql.matchAll(/^--\s*running code may lose:\s*(\w+(?:\.\w+)?)/gim)].map((match) => match[1]!),
    ),
  );
}
