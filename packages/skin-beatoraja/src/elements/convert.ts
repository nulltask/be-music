// How a value a skin wrote reads as the type of its field. beatoraja converts one (LuaJ's `toint` and `tojstring`, and
// libGDX's `Json` for a JSON skin), so a number may come in quotes and a text may come as a number.

/** The number a skin wrote, in quotes too: beatoraja converts a value to the type of its field (`r = "10"`). */
export function finiteNumber(value: unknown): number | undefined {
  // Most values are numbers already, and a skin holds tens of thousands of them.
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export function numberField(record: Readonly<Record<string, unknown>>, key: string, fallback: number): number {
  return finiteNumber(record[key]) ?? fallback;
}

/** The text of a field: a number or a boolean reads as beatoraja prints it, `undefined` is a field without a value. */
export function stringField(record: Readonly<Record<string, unknown>>, key: string): string | undefined {
  return printedValue(record[key]);
}

export function numberArrayField(record: Readonly<Record<string, unknown>>, key: string): ReadonlyArray<number> {
  const v = record[key];
  if (!Array.isArray(v)) return [];
  const out: number[] = [];
  for (const x of v) {
    const number = finiteNumber(x);
    if (number !== undefined) out.push(number);
  }
  return out;
}

/**
 * A Lua value as the text LuaJ prints where beatoraja wants a string, so `constantText = main_state.number(106)` shows
 * the number: whole numbers without a fraction, others at the precision of a `float`. `undefined` for a value without a
 * text of its own.
 */
export function printedValue(value: unknown): string | undefined {
  switch (typeof value) {
    case 'string':
      return value;
    case 'boolean':
      return String(value);
    case 'number':
      return luaNumberText(value);
    case 'object':
    case 'undefined':
    case 'function':
    case 'symbol':
    case 'bigint':
      return undefined;
  }
}

/**
 * A number as LuaJ prints it (`LuaInteger` / `LuaDouble.tojstring`): a whole one without a fraction, another one as
 * Java prints a `float`. `scripts/patch-fengari.ts` puts this very function into the Lua VM too, so it uses nothing of
 * its module.
 */
export function luaNumberText(value: number): string {
  if (Number.isNaN(value)) return 'nan';
  if (!Number.isFinite(value)) return value > 0 ? 'inf' : '-inf';
  if (Number.isInteger(value) && value >= -(2 ** 63) && value < 2 ** 63) return BigInt(value).toString();
  const float = Math.fround(value);
  if (!Number.isFinite(float)) return float > 0 ? 'Infinity' : '-Infinity';
  // The shortest digits that still name the same `float`.
  let digits = 1;
  while (Math.fround(Number(float.toPrecision(digits))) !== float) digits += 1;
  const shortest = Number(float.toPrecision(digits));
  const size = Math.abs(float);
  if (size === 0 || (size >= 0.001 && size < 10_000_000)) {
    return Number.isInteger(shortest) ? `${shortest}.0` : String(shortest);
  }
  const [mantissa = '', exponent] = shortest.toExponential().split('e');
  return `${mantissa.includes('.') ? mantissa : `${mantissa}.0`}E${Number(exponent)}`;
}
