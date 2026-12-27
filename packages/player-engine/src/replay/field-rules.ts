/**
 * What becomes of one field of a record that {@link applyFieldRules} rewrites: it is kept as it is, left out (only a
 * field the record can do without), or made by a function.
 */
export type FieldRule<Source, Key extends keyof Source, Context> =
  | 'keep'
  | (undefined extends Source[Key] ? 'drop' : never)
  | ((value: Source[Key], context: Context) => Source[Key]);

/**
 * A rule for every field of `Source`, the optional ones included. A field added to the type does not compile until it is
 * given one here, so no conversion leaves it out, or copies it as it is, without anyone having decided so.
 */
export type FieldRules<Source, Context> = {
  readonly [Key in keyof Source]-?: FieldRule<Source, Key, Context>;
};

/** `source` rewritten field by field by `rules`. A field without a value is left out. */
export function applyFieldRules<Source extends object, Context>(
  source: Source,
  rules: FieldRules<Source, Context>,
  context: Context,
): Source {
  const result: Partial<Source> = {};
  for (const key of Object.keys(rules) as (keyof Source)[]) {
    const rule: FieldRule<Source, keyof Source, Context> = rules[key];
    if (rule === 'drop') continue;
    const value = rule === 'keep' ? source[key] : rule(source[key], context);
    if (value !== undefined) result[key] = value;
  }
  return result as Source;
}
