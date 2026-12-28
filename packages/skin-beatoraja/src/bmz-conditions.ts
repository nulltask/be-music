// The conditions bmz-player reads in the place of a Lua script: comparisons and ops joined with `&&`, such as
// `"draw": "number(19062) >= 10 && number(19062) < 100"` (its `docs/skin.md`). Its antique skin writes them in a Lua
// skin, whose scripts do not know `number` as a global, so they are read here rather than turned into Lua.

import type { BeatorajaLuaFunctionValue, BeatorajaLuaRuntimeContext } from './lua.ts';
import { readBeatorajaLuaNumber, readBeatorajaLuaOption } from './lua-main-state.ts';

type Term = (context: BeatorajaLuaRuntimeContext) => boolean;

const COMPARISON = /^(number|event_index)\(\s*(\w+)\s*\)\s*(==|>=|<=|>|<)\s*(-?\d+(?:\.\d+)?)$/;
const OPTION = /^option\(\s*(-?\d+|!?[a-z]\w*)\s*\)$/;

/**
 * The function of a condition with `&&`, or `undefined` for any other text. `&&` is no Lua, so a text beatoraja can run
 * is never read here.
 */
export function compileBMZCondition(text: string): BeatorajaLuaFunctionValue | undefined {
  if (!text.includes('&&')) return undefined;
  const terms: Term[] = [];
  for (const part of text.split('&&')) {
    const term = readTerm(part.trim());
    if (term === undefined) return undefined;
    terms.push(term);
  }
  return {
    kind: 'beatoraja-lua-function',
    evaluate: (context = {}) => terms.every((term) => term(context)),
    dispose: () => undefined,
  };
}

function readTerm(text: string): Term | undefined {
  const option = OPTION.exec(text);
  if (option !== null) {
    const property = idOrName(option[1]!);
    return (context) => readBeatorajaLuaOption(context, property);
  }
  const comparison = COMPARISON.exec(text);
  if (comparison === null) return undefined;
  const [, call, argument, operator, literal] = comparison;
  const property = idOrName(argument!);
  // As in `main_state`, an index goes by its id alone.
  if (call === 'event_index' && typeof property === 'string') return undefined;
  const right = Number(literal);
  return (context) => {
    const left =
      typeof property === 'number' && call === 'event_index'
        ? (context.eventIndex?.(property) ?? 0)
        : readBeatorajaLuaNumber(context, property);
    return compare(left, operator!, right);
  };
}

function idOrName(text: string): number | string {
  return /^-?\d+$/.test(text) ? Number(text) : text;
}

function compare(left: number, operator: string, right: number): boolean {
  switch (operator) {
    case '==':
      return left === right;
    case '>=':
      return left >= right;
    case '<=':
      return left <= right;
    case '>':
      return left > right;
    default:
      return left < right;
  }
}
