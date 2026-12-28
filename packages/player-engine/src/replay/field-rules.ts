/**
 * What becomes of one field of a record that {@link applyFieldRules} rewrites: it is kept as it is, moved by the offset
 * (only a time), given by the caller, which puts it in the copy, left out (only a field the record can do without), or
 * made by a function.
 */
export type FieldRule<Source, Key extends keyof Source, Context> =
  | 'keep'
  | 'given'
  | (Source[Key] extends number | undefined ? 'shift' : never)
  | (undefined extends Source[Key] ? 'drop' : never)
  | ((value: Source[Key], context: Context) => Source[Key]);

/**
 * A rule for every field of `Source`, the optional ones included. A field added to the type does not compile until it is
 * given one here, so no conversion leaves it out, or copies it as it is, without anyone having decided so.
 */
export type FieldRules<Source, Context> = {
  readonly [Key in keyof Source]-?: FieldRule<Source, Key, Context>;
};

/** What a table of rules changes, without the fields it keeps: records of a play are rewritten some thousand times. */
interface RuleChanges {
  readonly shifted: readonly string[];
  readonly dropped: readonly string[];
  readonly made: readonly { readonly key: string; readonly rule: (value: unknown, context: unknown) => unknown }[];
}

const RULE_CHANGES = new WeakMap<object, RuleChanges>();

function ruleChangesOf(table: Readonly<Record<string, unknown>>): RuleChanges {
  let changes = RULE_CHANGES.get(table);
  if (changes === undefined) {
    const keys = Object.keys(table);
    changes = {
      shifted: keys.filter((key) => table[key] === 'shift'),
      dropped: keys.filter((key) => table[key] === 'drop'),
      made: keys
        .filter((key) => typeof table[key] === 'function')
        .map((key) => ({ key, rule: table[key] as RuleChanges['made'][number]['rule'] })),
    };
    RULE_CHANGES.set(table, changes);
  }
  return changes;
}

/**
 * Rewrites the fields of `copy`, a copy the caller makes of a record of the play (`{ ...note }`), by `rules`, and returns
 * it. Times move `offsetUs` earlier. A field that a rule makes no value for is left out. The copy is the caller's because
 * a spread is fast only where it meets a few kinds of records.
 */
export function applyFieldRules<Source extends object, Context>(
  copy: Source,
  rules: FieldRules<Source, Context>,
  offsetUs: number,
  context: Context,
): Source {
  rewriteFields(copy as Record<string, unknown>, ruleChangesOf(rules), offsetUs, context);
  return copy;
}

/** {@link applyFieldRules} for a list of copies: a play has thousands of notes and inputs to rewrite by one table. */
export function applyFieldRulesToAll<Source extends object, Context>(
  copies: Source[],
  rules: FieldRules<Source, Context>,
  offsetUs: number,
  context: Context,
): Source[] {
  const changes = ruleChangesOf(rules);
  for (const copy of copies) rewriteFields(copy as Record<string, unknown>, changes, offsetUs, context);
  return copies;
}

function rewriteFields(
  record: Record<string, unknown>,
  { shifted, dropped, made }: RuleChanges,
  offsetUs: number,
  context: unknown,
): void {
  for (const key of shifted) {
    const timeUs = record[key] as number | undefined;
    if (timeUs !== undefined) record[key] = timeUs - offsetUs;
  }
  for (const key of dropped) if (record[key] !== undefined) delete record[key];
  for (const { key, rule } of made) {
    const old = record[key];
    const value = rule(old, context);
    if (value !== undefined) record[key] = value;
    else if (old !== undefined) delete record[key];
  }
}
