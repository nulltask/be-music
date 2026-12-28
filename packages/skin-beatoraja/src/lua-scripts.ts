// Texts in the place of a property: `"draw": "number(100) > 5"`, `value = "score"`. beatoraja reads one as a property's
// name and, where it is none, as Lua (`JsonSkinSerializer.LuaScriptSerializer`, `LuaSkinLoader.serializeLuaScript`). An
// op may also be a condition of bmz-player's (`bmz-conditions.ts`).
//
// This runs once over a loaded skin and puts the id of the name or the function of the script in its place, so what
// reads the skin after it meets no text.

import { compileBMZCondition } from './bmz-conditions.ts';
import { isBeatorajaLuaFunctionValue, type BeatorajaLuaScriptCompiler } from './lua.ts';
import { beatorajaPropertyId } from './property-names.ts';

/** The kinds of property a field may hold. */
type Property = 'option' | 'number' | 'rate' | 'text' | 'timer' | 'event' | 'rateWriter' | 'textWriter';

type Fields = Readonly<Record<string, unknown>>;

const DESTINATION: Readonly<Record<string, Property>> = { timer: 'timer', draw: 'option', op: 'option' };

/** The properties of each list of a skin (`JsonSkin`). */
const LISTS: Readonly<Record<string, Readonly<Record<string, Property>>>> = {
  image: { timer: 'timer', act: 'event' },
  imageset: { value: 'number', act: 'event' },
  value: { timer: 'timer', value: 'number' },
  floatvalue: { timer: 'timer', value: 'rate' },
  text: { value: 'text', event: 'textWriter' },
  slider: { timer: 'timer', value: 'rate', event: 'rateWriter' },
  graph: { timer: 'timer', value: 'rate' },
  hiddenCover: { timer: 'timer' },
  liftCover: { timer: 'timer' },
  destination: DESTINATION,
  customEvents: { condition: 'option', action: 'event' },
  customTimers: { timer: 'timer' },
};

/** The fields that hold destinations, in the objects that have some of their own. */
const DESTINATIONS_WITHIN: Readonly<Record<string, readonly string[]>> = {
  note: ['group', 'bpm', 'stop', 'time'],
  judge: ['images', 'numbers'],
  songlist: ['listoff', 'liston', 'text', 'level', 'lamp', 'playerlamp', 'rivallamp', 'trophy', 'label', 'graph'],
};

/** A Lua skin also takes an event by name and an id in quotes; a JSON skin runs both as scripts. */
export type BeatorajaSkinScriptFormat = 'json' | 'lua';

/**
 * `skin` with an id or a function for every text in the place of a property. What holds none is shared with `skin`,
 * so a skin without any comes back as it is.
 */
export function compileBeatorajaSkinScripts<T extends object>(
  skin: T,
  format: BeatorajaSkinScriptFormat,
  compile: BeatorajaLuaScriptCompiler,
): T {
  const read = (property: Property, text: string): unknown => readProperty(property, text, format, compile);
  const fields = skin as Fields;
  const compiled = mapFields(fields, (name, value) => {
    const properties = Object.hasOwn(LISTS, name) ? LISTS[name] : undefined;
    if (properties !== undefined) return mapEntries(value, (entry) => compileEntry(entry, properties, read));
    const within = Object.hasOwn(DESTINATIONS_WITHIN, name) ? DESTINATIONS_WITHIN[name] : undefined;
    if (within === undefined) return value;
    return mapEntries(value, (entry) =>
      mapFields(entry, (field, destinations) =>
        within.includes(field)
          ? mapEntries(destinations, (destination) => compileEntry(destination, DESTINATION, read))
          : destinations,
      ),
    );
  });
  return compiled as T;
}

function readProperty(
  property: Property,
  text: string,
  format: BeatorajaSkinScriptFormat,
  compile: BeatorajaLuaScriptCompiler,
): unknown {
  // A text's writer has no id there either.
  if (format === 'lua' && property !== 'textWriter') {
    const id = text.trim() === '' ? Number.NaN : Number(text);
    if (Number.isFinite(id)) return Math.trunc(id);
  }
  switch (property) {
    case 'option':
      return optionId(text) ?? compileBMZCondition(text) ?? compile('expression', text);
    case 'number':
    case 'rate':
    case 'text':
      return beatorajaPropertyId(property, text) ?? compile('expression', text);
    case 'timer':
      return compile('timer', text);
    case 'event':
      return (format === 'lua' ? beatorajaPropertyId('event', text) : undefined) ?? compile('statement', text);
    case 'rateWriter':
      return (format === 'lua' ? beatorajaPropertyId('rate', text) : undefined) ?? compile('statement', text);
    case 'textWriter':
      return beatorajaPropertyId('text', text) ?? compile('statement', text);
  }
}

/** The id of an op's name; behind each `!` it is the op's negation. */
function optionId(name: string): number | undefined {
  if (!name.startsWith('!')) return beatorajaPropertyId('option', name);
  const id = optionId(name.slice(1));
  return id === undefined ? undefined : -id;
}

function compileEntry(
  entry: Fields,
  properties: Readonly<Record<string, Property>>,
  read: (property: Property, text: string) => unknown,
): Fields {
  return mapFields(entry, (name, value) => {
    // Only a text can name a property, or one in a list; nearly every field is a number.
    if (typeof value !== 'string' && !Array.isArray(value)) return value;
    const property = Object.hasOwn(properties, name) ? properties[name] : undefined;
    if (property === undefined) return value;
    if (typeof value === 'string') return read(property, value);
    // Only a destination's `op` is a list. One that reads as nothing is no condition.
    if (name !== 'op' || !Array.isArray(value) || !value.some((item) => typeof item === 'string')) return value;
    return value
      .map((item: unknown) => (typeof item === 'string' ? read(property, item) : item))
      .filter((item) => item !== undefined);
  });
}

/** Maps the objects of a list, those in `{ if, value, values }` too, or the one object in its place. */
function mapEntries(value: unknown, map: (entry: Fields) => Fields): unknown {
  if (Array.isArray(value)) {
    // Made at the first entry that changes: nearly every list of a skin comes back as it is.
    let mapped: unknown[] | undefined;
    for (let index = 0; index < value.length; index += 1) {
      const item: unknown = value[index];
      const next = mapEntries(item, map);
      if (mapped === undefined && next !== item) mapped = value.slice(0, index);
      mapped?.push(next);
    }
    return mapped ?? value;
  }
  if (!isFields(value)) return value;
  if (!isConditional(value)) return map(value);
  return mapFields(value, (name, branch) => (name === 'value' || name === 'values' ? mapEntries(branch, map) : branch));
}

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !isBeatorajaLuaFunctionValue(value);
}

/** `{ if, value, values }` before the options are known; the last of several may have no `if`. */
function isConditional(entry: Fields): boolean {
  return ('if' in entry && ('value' in entry || 'values' in entry)) || isFields(entry.value);
}

/** Maps the fields of an object: `undefined` takes one away, and an object none of whose fields change is itself. */
function mapFields(fields: Fields, map: (name: string, value: unknown) => unknown): Fields {
  let mapped: Record<string, unknown> | undefined;
  // `for…in` over a skin's plain objects reads a field without looking its name up again.
  for (const name in fields) {
    const value = fields[name];
    const next = map(name, value);
    if (next === value) continue;
    mapped ??= { ...fields };
    if (next === undefined) delete mapped[name];
    else mapped[name] = next;
  }
  return mapped ?? fields;
}
