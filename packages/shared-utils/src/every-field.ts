/**
 * An object that names every field of `Source`, the optional ones too: `undefined` says that the field is left out. A
 * field added to `Source` does not compile until each place that builds one this way has decided on it.
 */
export type EveryField<Source> = { [Field in keyof Required<Source>]: Source[Field] };

/** The object without the fields that are `undefined`, in the order it names them. */
export function withoutUndefined<Source extends object>(fields: EveryField<Source>): Source {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Source;
}
