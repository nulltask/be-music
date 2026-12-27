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

/** A table of rules without the fields it drops, as two lists: a record of a play is rewritten some thousand times. */
interface RuleList {
  readonly keys: readonly PropertyKey[];
  readonly rules: readonly ('keep' | ((value: never, context: never) => unknown))[];
}

const RULE_LISTS = new WeakMap<object, RuleList>();

function ruleListOf(table: Readonly<Record<string, unknown>>): RuleList {
  let list = RULE_LISTS.get(table);
  if (list === undefined) {
    const keys = Object.keys(table).filter((key) => table[key] !== 'drop');
    list = { keys, rules: keys.map((key) => table[key] as RuleList['rules'][number]) };
    RULE_LISTS.set(table, list);
  }
  return list;
}

/** `source` rewritten field by field by `rules`. A field without a value is left out. */
export function applyFieldRules<Source extends object, Context>(
  source: Source,
  rules: FieldRules<Source, Context>,
  context: Context,
): Source {
  const list = ruleListOf(rules);
  const result: Partial<Source> = {};
  for (let index = 0; index < list.keys.length; index += 1) {
    const key = list.keys[index] as keyof Source;
    const rule = list.rules[index] as
      | 'keep'
      | ((value: Source[keyof Source], context: Context) => Source[keyof Source]);
    const value = rule === 'keep' ? source[key] : rule(source[key], context);
    if (value !== undefined) result[key] = value;
  }
  return result as Source;
}
