import type { Row } from '../db/rows.ts';

/** Why a file a recipe's extension names is delivered as it is. */
export type KeptReason = 'not-convertible' | 'conversion-failed' | 'not-smaller';

/** What a web recipe made of a source (`derived_files`): where the result is, or why there is none. */
export type DerivedPointer = { sha256: string; size: number } | { kept: KeptReason };

/** D1 binds at most 100 values to a statement: one for the recipe, the rest for the sources. */
const SOURCES_PER_QUERY = 90;

/** Pointers written in one batch: a job that dies loses at most this many, which its rerun converts again. */
export const DERIVED_WRITE_BATCH = 50;

type DerivedRow = Row<'derived_files', 'source_sha256' | 'sha256' | 'size' | 'kept'>;

/** The pointers a recipe has for these sources, by the source's SHA-256, in one round trip. */
export async function loadDerivedPointers(
  db: D1Database,
  recipeId: string,
  sources: readonly string[],
): Promise<Map<string, DerivedPointer>> {
  const pointers = new Map<string, DerivedPointer>();
  if (sources.length === 0) return pointers;
  const statements: D1PreparedStatement[] = [];
  for (let start = 0; start < sources.length; start += SOURCES_PER_QUERY) {
    const chunk = sources.slice(start, start + SOURCES_PER_QUERY);
    statements.push(
      db
        .prepare(
          `select source_sha256, sha256, size, kept from derived_files
           where recipe_id = ? and source_sha256 in (${chunk.map(() => '?').join(', ')})`,
        )
        .bind(recipeId, ...chunk),
    );
  }
  for (const result of await db.batch<DerivedRow>(statements)) {
    for (const row of result.results) {
      if (row.kept !== null) pointers.set(row.source_sha256, { kept: row.kept });
      else if (row.sha256 !== null && row.size !== null) {
        pointers.set(row.source_sha256, { sha256: row.sha256, size: row.size });
      }
    }
  }
  return pointers;
}

/**
 * Records pointers in batches of `DERIVED_WRITE_BATCH`: `add` writes once a batch is full, `flush` writes the rest and
 * waits for every write.
 */
export function derivedPointerWriter(
  db: D1Database,
  now: () => number,
): {
  add(recipe: { recipeId: string; toolchain: string }, sourceSha256: string, pointer: DerivedPointer): void;
  flush(): Promise<void>;
} {
  let pending: D1PreparedStatement[] = [];
  const writes: Promise<void>[] = [];
  let failure: unknown;
  const write = () => {
    if (pending.length === 0) return;
    writes.push(
      db.batch(pending).then(
        () => undefined,
        (error: unknown) => {
          failure ??= error;
        },
      ),
    );
    pending = [];
  };
  return {
    add(recipe, sourceSha256, pointer) {
      const converted = 'kept' in pointer ? undefined : pointer;
      pending.push(
        db
          .prepare(
            `insert into derived_files (recipe_id, source_sha256, sha256, size, kept, toolchain, created_at)
             values (?, ?, ?, ?, ?, ?, ?)
             on conflict (recipe_id, source_sha256) do update set sha256 = excluded.sha256, size = excluded.size,
               kept = excluded.kept, toolchain = excluded.toolchain, created_at = excluded.created_at`,
          )
          .bind(
            recipe.recipeId,
            sourceSha256,
            converted?.sha256 ?? null,
            converted?.size ?? null,
            'kept' in pointer ? pointer.kept : null,
            recipe.toolchain,
            now(),
          ),
      );
      if (pending.length >= DERIVED_WRITE_BATCH) write();
    },
    async flush() {
      write();
      await Promise.all(writes);
      if (failure !== undefined) throw failure;
    },
  };
}
