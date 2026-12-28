/**
 * An object that names every field of `Source`, the optional ones too: `undefined` says that the field is left out. A
 * field added to `Source` does not compile until each place that builds one this way has decided on it.
 */
export type EveryField<Source> = { [Field in keyof Required<Source>]: Source[Field] };

/** The object without the fields that are `undefined`, in the order it names them. */
export function withoutUndefined<Source extends object>(fields: EveryField<Source>): Source {
  const kept: Partial<Source> = {};
  for (const field in fields) if (fields[field] !== undefined) kept[field] = fields[field];
  return kept as Source;
}

/**
 * Takes no type but `never`: `NoneLeftOut<Exclude<keyof Source, Listed>>` does not compile while a field of `Source` is
 * missing from `Listed`, and the error names it.
 */
export type NoneLeftOut<Missing extends never> = Missing;
