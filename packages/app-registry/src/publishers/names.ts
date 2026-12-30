import { outboxStatement } from '../catalogs/events.ts';
import type { RegistryData } from '../context.ts';

/**
 * The statements that change what the Publisher `id` is called, to run in one batch; with `whileSlug`, only while it
 * still has that slug. Nothing else changes a slug or a display name after the Publisher's creation: the catalogs keep
 * a copy of the display name, so a new one is stored together with the outbox event that has them built again. The
 * event comes first, as it compares the new name with the stored one: a change of the slug alone writes none.
 */
export function publisherNameStatements(
  c: RegistryData,
  id: string,
  to: { readonly slug: string; readonly displayName?: string },
  whileSlug?: string,
): D1PreparedStatement[] {
  const { slug, displayName } = to;
  const found =
    whileSlug === undefined
      ? { sql: 'id = ?1', params: [id] }
      : { sql: 'id = ?1 and slug = ?2', params: [id, whileSlug] };
  const [first, second, third] = [1, 2, 3].map((offset) => `?${found.params.length + offset}`);
  return [
    ...(displayName === undefined
      ? []
      : [
          outboxStatement(
            c,
            'publisher.renamed',
            { publisherId: id },
            {
              sql: `exists (select 1 from publishers where ${found.sql} and display_name <> ${first})`,
              params: [...found.params, displayName],
            },
          ),
        ]),
    c.env.DB.prepare(
      `update publishers set slug = ${first}, display_name = coalesce(${second}, display_name), updated_at = ${third}
       where ${found.sql}`,
    ).bind(...found.params, slug, displayName ?? null, c.get('deps').now()),
  ];
}
