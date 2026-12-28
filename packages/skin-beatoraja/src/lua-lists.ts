// The lists of a Lua skin. beatoraja reads a table in the place of a list by the values of its keys
// (`LuaSkinLoader.fromLuaValue`), so one with a gap, or with a name among its entries, is a list too:
// `op = { 901, side == 1 and 920 or nil, 32 }`, `destination = { background = {...}, {...} }`. A Lua table says nothing
// of the field it is for, so such a one comes out of the Lua state as an object.

import { isBeatorajaLuaFunctionValue } from './lua.ts';

type Fields = Readonly<Record<string, unknown>>;

/** The fields of an object that are lists, with what their entries hold, and those that are objects with lists. */
interface Shape {
  readonly lists?: Readonly<Record<string, Shape>>;
  readonly objects?: Readonly<Record<string, Shape>>;
}

/** An entry with no list of its own: a number, a name, or an object of them. */
const ENTRY: Shape = {};

const entries = (...names: readonly string[]): Readonly<Record<string, Shape>> =>
  Object.fromEntries(names.map((name) => [name, ENTRY]));

const destinations = (...names: readonly string[]): Readonly<Record<string, Shape>> =>
  Object.fromEntries(names.map((name) => [name, DESTINATION]));

const DESTINATION: Shape = { lists: entries('offsets', 'op', 'dst') };

/** `JsonSkin.Skin`, and the `number` of the skin's own settings. */
const SKIN: Shape = {
  lists: {
    ...entries('filepath', 'offset', 'number', 'source', 'font', 'image', 'text', 'slider', 'graph'),
    ...entries('judgegraph', 'bpmgraph', 'hiterrorvisualizer', 'timingvisualizer', 'timingdistributiongraph'),
    ...entries('hiddenCover', 'liftCover', 'pmchara', 'customEvents', 'customTimers'),
    category: { lists: entries('item') },
    property: { lists: entries('item') },
    imageset: { lists: entries('images') },
    value: { lists: entries('offset') },
    floatvalue: { lists: entries('offset') },
    gaugegraph: { lists: entries('color') },
    judge: { lists: destinations('images', 'numbers') },
    destination: DESTINATION,
  },
  objects: {
    gauge: { lists: entries('nodes') },
    note: {
      lists: {
        ...entries('note', 'lnstart', 'lnend', 'lnbody', 'lnbodyActive', 'lnactive', 'mine', 'hidden', 'processed'),
        ...entries('hcnstart', 'hcnend', 'hcnbody', 'hcnactive', 'hcnbodyActive', 'hcndamage', 'hcnbodyMiss'),
        ...entries('hcnreactive', 'hcnbodyReactive', 'dst', 'expansionrate', 'size'),
        ...destinations('group', 'bpm', 'stop', 'time'),
      },
    },
    songlist: {
      lists: {
        ...entries('clickable'),
        ...destinations('listoff', 'liston', 'text', 'level', 'lamp', 'playerlamp', 'rivallamp', 'trophy', 'label'),
      },
    },
  },
};

/** `skin` with a list for every table in the place of one. What has none to change is shared with `skin`. */
export function readBeatorajaLuaLists<T>(skin: T): T {
  return readObject(skin, SKIN) as T;
}

function readObject(value: unknown, shape: Shape): unknown {
  if (!isFields(value)) return value;
  let read: Record<string, unknown> | undefined;
  for (const [name, field] of Object.entries(value)) {
    const list = ownShape(shape.lists, name);
    const object = list === undefined ? ownShape(shape.objects, name) : undefined;
    const next = list !== undefined ? readList(field, list) : object !== undefined ? readObject(field, object) : field;
    if (next === field) continue;
    read ??= { ...value };
    read[name] = next;
  }
  return read ?? value;
}

function readList(value: unknown, entry: Shape): unknown {
  // `{ if, value, values }` in the place of a list is not beatoraja's, but Be-Music reads it as in a JSON skin.
  if (isFields(value) && !('if' in value)) return valuesInOrder(value).map((item) => readObject(item, entry));
  if (!Array.isArray(value)) return value;
  const read = value.map((item: unknown) => readObject(item, entry));
  return read.every((item, index) => item === value[index]) ? value : read;
}

/** The values of a table: of the indexes from 1 on, then of the other keys as they were added. */
function valuesInOrder(table: Fields): unknown[] {
  const { 0: zero, ...rest } = table as Readonly<Record<string | number, unknown>>;
  return [...Object.values(rest), ...(Object.hasOwn(table, '0') ? [zero] : [])];
}

function ownShape(shapes: Readonly<Record<string, Shape>> | undefined, name: string): Shape | undefined {
  return shapes !== undefined && Object.hasOwn(shapes, name) ? shapes[name] : undefined;
}

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !isBeatorajaLuaFunctionValue(value);
}
