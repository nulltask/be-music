import * as v from 'valibot';

/** The body of a visibility change (docs/registry-spec.md section 3.3): `{ "visibility": … }`, one of `choices`. */
export const visibilitySchema = <V extends string>(choices: readonly [V, ...V[]]) =>
  v.strictObject({ visibility: v.picklist(choices) });
