// The other files a JSON skin takes parts from: `{ "include": "parts/play.json" }` (`JsonSkinSerializer`).
//
//   - in a list, it stands for the entries of the file's list, or for the one object in it;
//   - in the place of a whole list or of one object, for what the file holds.
//
// The path is relative to the file that names it. A file that is not there stands for nothing. Conditions are resolved
// afterwards (`conditions.ts`), so an included file can hold them too.

type Fields = Readonly<Record<string, unknown>>;

/** A file an include names. */
export interface BeatorajaIncludedFile {
  /** The path the includes in it are relative to. */
  readonly path: string;
  /** Its JSON. */
  readonly value: unknown;
}

/** Reads the file `path` stands for in the file `from`; `undefined` when there is none. */
export type ReadBeatorajaInclude = (path: string, from: string) => BeatorajaIncludedFile | undefined;

/** The fields whose entries beatoraja reads as they are, without includes. */
const PLAIN_FIELDS: ReadonlySet<string> = new Set([
  'category',
  'number',
  'bpmgraph',
  'hiddenCover',
  'liftCover',
  'pmchara',
]);

/** The fields that hold a list, by the field of the object they are in (`''` for the skin itself). */
const LIST_FIELDS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries({
    '':
      'property filepath offset source font image imageset value floatvalue text slider graph gaugegraph judgegraph ' +
      'hiterrorvisualizer timingvisualizer timingdistributiongraph judge customEvents customTimers destination',
    note: 'group time bpm stop',
    judge: 'images numbers',
    songlist: 'listoff liston text level lamp playerlamp rivallamp trophy label',
  }).map(([owner, names]) => [owner, new Set(names.split(' '))]),
);

/** Nothing: an include whose file is missing. */
const NO_FILE = Symbol('no file');

/**
 * `skin`, read from `path`, with the parts it includes in their places, and a list's single object as a list of one.
 * What needs neither is shared with `skin`, so a skin without includes comes back as it is.
 */
export function resolveBeatorajaSkinIncludes<T extends object>(skin: T, path: string, read: ReadBeatorajaInclude): T {
  return resolveObject(skin as Fields, '', { path, read, open: [path] }) as T;
}

interface Context {
  /** The file being read. */
  readonly path: string;
  readonly read: ReadBeatorajaInclude;
  /** The files being read, outermost first: one of them including itself again has nothing to add. */
  readonly open: readonly string[];
}

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInclude(value: unknown): value is Fields & { readonly include: string } {
  return isFields(value) && typeof value.include === 'string';
}

/** `owner` is the field the object was found in. */
function resolveObject(fields: Fields, owner: string, context: Context): Fields {
  let resolved: Record<string, unknown> | undefined;
  // `for…in` over JSON's plain objects reads a field without looking its name up again.
  for (const name in fields) {
    const value = fields[name];
    // Nearly every field of a skin is a number or a text, which includes nothing.
    if (typeof value !== 'object' || value === null) continue;
    if (owner === '' && PLAIN_FIELDS.has(name)) continue;
    // The branches of a conditional entry stand where the entry does.
    const place = name === 'value' || name === 'values' ? (owner === '' ? name : owner) : name;
    const next = resolveField(value, place, name === 'dst' || LIST_FIELDS.get(owner)?.has(name) === true, context);
    if (next === value) continue;
    resolved ??= { ...fields };
    if (next === NO_FILE) delete resolved[name];
    else resolved[name] = next;
  }
  return resolved ?? fields;
}

function resolveField(value: unknown, owner: string, isList: boolean, context: Context): unknown {
  const next = isInclude(value) ? resolveInclude(value.include, owner, context) : resolveValue(value, owner, context);
  return isList && isFields(next) ? [next] : next;
}

function resolveValue(value: unknown, owner: string, context: Context): unknown {
  if (Array.isArray(value)) return resolveArray(value, owner, context);
  return isFields(value) ? resolveObject(value, owner, context) : value;
}

function resolveArray(items: readonly unknown[], owner: string, context: Context): readonly unknown[] {
  // Made at the first item that changes: nearly every list of a skin comes back as it is.
  let resolved: unknown[] | undefined;
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!isInclude(item) || ('if' in item && ('value' in item || 'values' in item))) {
      const next = resolveValue(item, owner, context);
      if (resolved === undefined && next !== item) resolved = items.slice(0, index);
      resolved?.push(next);
      continue;
    }
    resolved ??= items.slice(0, index);
    const included = resolveInclude(item.include, owner, context);
    if (Array.isArray(included)) for (const part of included) resolved.push(part);
    else if (isFields(included)) resolved.push(included);
  }
  return resolved ?? items;
}

function resolveInclude(path: string, owner: string, context: Context): unknown {
  const file = context.read(path, context.path);
  if (file === undefined || context.open.includes(file.path)) return NO_FILE;
  const inside: Context = { path: file.path, read: context.read, open: [...context.open, file.path] };
  // A file that is an include itself stands for what it includes.
  if (isInclude(file.value)) return resolveInclude(file.value.include, owner, inside);
  return resolveValue(file.value, owner, inside);
}
