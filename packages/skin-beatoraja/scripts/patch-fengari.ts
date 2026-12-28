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
 * fengari makes a value for every register of the caller and of the callee on each call, and a record of the call, so a
 * skin with a few hundred functions made most of the frame's garbage there. A register keeps its value past the top of
 * the stack instead, as nil, and the next call takes it over; the record of a call is taken over as in Lua itself.
 *
 * A closure holds the value of the register it captured. Lua closes it (`luaF_close` puts a new value in the register)
 * before the function returns or the block of the variable ends, so no closure holds a value past the top.
 */
const CALLS: readonly Rewrite[] = [
  // luaD_adjust_top. `void 0` is a slot no register has used, or one a library function popped.
  [
    /for\(;t\.top<e;\)t\.stack\[t\.top\+\+\]=new w\.TValue\(h,null\);else for\(;t\.top>e;\)\(t\.stack\[--t\.top\]=void 0\)/g,
    1,
    'for(;t.top<e;t.top++)void 0===t.stack[t.top]&&(t.stack[t.top]=new w.TValue(h,null));else for(;t.top>e;)t.stack[--t.top].setnilvalue()',
  ],
  // moveresults, which drops the registers of the function that returned.
  [
    /for\(let e=t\.top;e>=(n\+r|u);e--\)\(t\.stack\[e\]=void 0\)/g,
    2,
    'for(let e=t.top-1;e>=$1;e--)t.stack[e].setnilvalue()',
  ],
  // luaE_extendCI, luaD_poscall and the tail call, which dropped the record.
  [
    /let e=new A;return t\.ci\.next=e,e\.previous=t\.ci,e\.next=null,t\.ci=e,e\}/g,
    1,
    'let e=t.ci.next;return null===e&&(e=new A,t.ci.next=e,e.previous=t.ci),t.ci=e,e}',
  ],
  [/return t\.ci=e\.previous,t\.ci\.next=null,/g, 1, 'return t.ci=e.previous,'],
  [/\|=bt\.CIST_TAIL,a\.next=null,/g, 1, '|=bt.CIST_TAIL,'],
  // The hook that counts instructions (`lua-limits.ts`): counted in the loop of the VM, without a call for each.
  [
    /t\.hookmask&\(r\|a\)&&Nt\.luaG_traceexec\(t\);/g,
    1,
    't.hookmask&(r|a)&&(t.hookcount<2||t.hookmask&r?Nt.luaG_traceexec(t):t.hookcount--);',
  ],
];

/**
 * LuaJ's numbers in place of Lua 5.3's. A whole number that fits 32 bits is an integer however it came about (`10 / 2`,
 * `"4" * 2`, `5.0`), so it prints without a fraction and keys a table alike; a sum or a product past 32 bits goes on as
 * a float where 5.3 wraps around, and so do a numeral (`0xFFFFFFFF`) and the index of a `for`; and a library function
 * truncates a fraction where it wants an integer (`string.format("%d", 3.7)`), which 5.3 refuses.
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
  // The loop of a `for` with integers ran on from -2147483648 past 2147483647. A limit past 32 bits takes the float loop.
  [/r=t\.stack\[i\]\.value\+n\|0,/g, 1, 'r=t.stack[i].value+n,'],
  [/r\.value=t-u\.value\|0\}/g, 1, 'r.value=t-u.value}'],
  [
    /r\.ttisinteger\(\)&&u\.ttisinteger\(\)&&\(n=Vt\(a,u\.value\)\)/g,
    1,
    'r.ttisinteger()&&u.ttisinteger()&&!(a.ttisfloat()&&Math.abs(a.value)>2147483647)&&(n=Vt(a,u.value))',
  ],
  // l_str2int, which reads a hexadecimal and a whole decimal numeral.
  [/r=10\*r\+u\|0,/g, 1, 'r=10*r+u,'],
  [/r=16\*r\+ht\(t\[n\]\)\|0,/g, 1, 'r=16*r+ht(t[n]),'],
  [/\{n:0\|\(e\?-r:r\),i:n\}/g, 1, '{n:e?-r:r,i:n}'],
  [/\(e\.setivalue\(n\.n\),n\.i\+1\)/g, 1, '(e.setfltvalue(n.n),n.i+1)'],
  // tonumber with a base.
  [/return isNaN\(r\)\?null:0\|r\}/g, 1, 'return isNaN(r)?null:r}'],
  [/return I\(t,r\),1\}return M\(t\),1\}/g, 1, 'return I(t,0),t.stack[t.top-1].setfltvalue(r),1}return M(t),1}'],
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

/**
 * A backslash LuaJ knows no escape for leaves the character after it (`LexState.read_string`), so `"\("` is `(`. 5.3
 * refuses the whole file. That holds for `\u` too, which 5.3 reads as a code point and LuaJ does not know.
 */
const ESCAPES: readonly Rewrite[] = [
  [/case 117:q\(t\),e="no_save";break;/g, 1, ''],
  [
    /Y\(t,f\(t\.current\),l\("invalid escape sequence",!0\)\),n=W\(t\),e="only_save"/g,
    1,
    'f(t.current)?(n=W(t),e="only_save"):(n=t.current,e="read_save")',
  ],
];

export function patchFengariBundle(bundle: string): string {
  let patched = bundle;
  for (const [from, count, to] of [...STACK, ...CALLS, ...NUMBERS, ...ESCAPES]) {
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
