// Rewrites the bundle of `fengari-web` for the skin evaluator. pnpm keys a patch by version, so an upgrade needs this again:
//
//   pnpm patch fengari-web@<version> --ignore-existing --edit-dir <dir>
//   node packages/skin-beatoraja/scripts/patch-fengari.ts <dir>/dist/fengari-web.bundle.js
//   pnpm patch-commit <dir>
//
// `src/fengari-patch.test.ts` fails while the patch is missing.

import { readFileSync, writeFileSync } from 'node:fs';
import { luaNumberText } from '../src/elements/convert.ts';

/** A piece of the bundle, how often it occurs in it, and what takes its place. */
type Rewrite = readonly [from: RegExp, count: number, to: string];

/**
 * fengari shrinks the Lua stack with `delete` on every call and return, which leaves the array holey and took ~40 % of
 * a Lua skin's frame time (#344). Reads see `undefined` either way.
 */
const STACK: readonly Rewrite[] = [[/delete (t\.stack\[[^\]]*\])/g, 29, '($1=void 0)']];

/**
 * LuaJ's numbers in place of Lua 5.3's. A whole number that fits 32 bits is an integer however it came about (`10 / 2`,
 * `"4" * 2`, `5.0`), so it prints without a fraction and keys a table alike; a sum or a product past 32 bits goes on as
 * a float where 5.3 wraps around; and a library function truncates a fraction where it wants an integer
 * (`string.format("%d", 3.7)`), which 5.3 refuses.
 */
const NUMBERS: readonly Rewrite[] = [
  // TValue.setfltvalue: every result of the VM's arithmetic and every numeral with a fraction or an exponent.
  [
    /setfltvalue\(t\)\{this\.type=m,this\.value=t\}/g,
    1,
    'setfltvalue(t){(0|t)===t?(this.type=N,this.value=0|t):(this.type=m,this.value=t)}',
  ],
  // lua_pushnumber: the results of the libraries.
  [/t\.stack\[t\.top\]=new z\(O,e\),J\(t\)/g, 1, 't.stack[t.top]=new z(O,e),t.stack[t.top].setfltvalue(e),J(t)'],
  // The loop of a `for` with a fraction asks for the type of its index, which has to stay a float at a whole start.
  [/t\.stack\[i\]\.setfltvalue\(l-n\)/g, 1, 't.stack[i].setfltvalue(.5),t.stack[i].value=l-n'],
  // OP_ADD, OP_SUB, OP_MUL, OP_MOD and OP_UNM of two integers.
  [/setivalue\(r\.value\+a\.value\|0\)/g, 1, 'setfltvalue(r.value+a.value)'],
  [/setivalue\(r\.value-a\.value\|0\)/g, 1, 'setfltvalue(r.value-a.value)'],
  [/setivalue\(zt\(r\.value,a\.value\)\)/g, 1, 'setfltvalue(r.value*a.value)'],
  [/setivalue\(Jt\(t,r\.value,a\.value\)\)/g, 1, 'setfltvalue(gt(t,r.value,a.value))'],
  [/setivalue\(0\|-n\.value\)/g, 1, 'setfltvalue(-n.value)'],
  // luaO_arith, which folds constants: the float arithmetic for integers too.
  [/_\.setivalue\(Ut\(t,e,n\.value,i\.value\)\)/g, 1, '_.setfltvalue(mt(t,e,n.value,i.value))'],
  // luaL_checkinteger.
  [
    /let n=ft\(t,e\);return!1===n&&function\(t,e\)\{y\(t,e\)\?Bt\(t,e,Et\("number has no integer representation",!0\)\):zt\(t,e,f\)\}\(t,e\),n/g,
    1,
    'let n=ft(t,e);return!1===n&&(n=Math.trunc(Qt(t,e))||0),n',
  ],
  // lua_number2str, and the ".0" luaO_tostring puts after a float without a fraction.
  [
    /function\(t\)\{return String\(Number\(t\.toPrecision\(14\)\)\)\}/g,
    1,
    luaNumberText.toString().replaceAll('$', '$$$$'),
  ],
  [/!Z&&\/\^\[-0123456789\]\+\$\/\.test\(t\)&&\(t\+="\.0"\),/g, 1, ''],
];

export function patchFengariBundle(bundle: string): string {
  let patched = bundle;
  for (const [from, count, to] of [...STACK, ...NUMBERS]) {
    const found = patched.match(from)?.length ?? 0;
    if (found !== count) throw new Error(`${from} occurs ${found} times in the bundle, not ${count}`);
    patched = patched.replace(from, to);
  }
  return patched;
}

if (import.meta.main) {
  const path = process.argv[2];
  if (path === undefined) throw new Error('usage: node patch-fengari.ts <dist/fengari-web.bundle.js>');
  writeFileSync(path, patchFengariBundle(readFileSync(path, 'utf8')));
}
