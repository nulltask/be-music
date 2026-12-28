import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

// `patches/fengari-web@0.1.4.patch` is what `scripts/patch-fengari.ts` makes of the bundle. A fengari-web upgrade drops
// the patch silently (pnpm keys it by version), so this fails until the patch is regenerated as the script says. What
// the numbers do is in `lua-base.test.ts`, and that calls keep Lua's meaning in `lua-calls.test.ts`.
describe('the patch of fengari-web', () => {
  const bundle = readFileSync(createRequire(import.meta.url).resolve('fengari-web'), 'utf8');

  it('leaves no stack slot deleted in the bundle the evaluator loads', () => {
    expect(bundle).not.toMatch(/delete t\.stack\[/);
    expect(bundle.match(/\(t\.stack\[[^\]]*\]=void 0\)/g)).toHaveLength(26);
  });

  it('takes the registers and the records of calls over', () => {
    expect(bundle.match(/t\.stack\[(--t\.top|e)\]\.setnilvalue\(\)/g)).toHaveLength(3);
    expect(bundle).not.toMatch(/\.next=null,(q\(|e=t\.ci)/);
  });

  it('reads an escape LuaJ does not know as the character after the backslash', () => {
    expect(bundle).not.toContain('invalid escape sequence');
  });

  it('prints numbers with the function the skin elements use', () => {
    expect(bundle.match(/lua_number2str=function luaNumberText\(/g)).toHaveLength(1);
  });
});
