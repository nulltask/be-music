import { describe, expect, it } from 'vite-plus/test';
import { STRICT_JSON_MAX_DEPTH, isWellFormedUTF16, parseStrictJSON } from './strict-json.ts';

describe('parseStrictJSON', () => {
  it('parses what JSON.parse parses', () => {
    const text = '{"a":[1,-2.5e3,true,false,null],"b":"x\\u00e9\\n\\/","c":{}}';
    expect(parseStrictJSON(text)).toEqual({ ok: true, value: JSON.parse(text) });
  });

  it('refuses duplicate keys, even when nested', () => {
    expect(parseStrictJSON('{"a":{"b":1,"b":2}}')).toMatchObject({ ok: false, code: 'DUPLICATE_KEY', offset: 12 });
  });

  it('treats __proto__ as an ordinary key', () => {
    const result = parseStrictJSON('{"__proto__":{"polluted":true}}');
    expect(result.ok).toBe(true);
    const value = (result as { value: Record<string, unknown> }).value;
    expect(Object.keys(value)).toEqual(['__proto__']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('refuses lone surrogates but keeps pairs', () => {
    expect(parseStrictJSON('"\\ud800"')).toMatchObject({ ok: false, code: 'LONE_SURROGATE' });
    expect(parseStrictJSON('"\\ud83c\\udfb5"')).toEqual({ ok: true, value: '\u{1f3b5}' });
  });

  it.each(['', '{', '[1,]', '{"a":1,}', "{'a':1}", '01', '1.', 'NaN', '"\t"', '"\\x"', 'true false', '1e999'])(
    'refuses %j',
    (text) => {
      expect(parseStrictJSON(text)).toMatchObject({ ok: false, code: 'INVALID_JSON' });
    },
  );

  it('refuses nesting past the limit', () => {
    const deep = '['.repeat(STRICT_JSON_MAX_DEPTH + 1) + ']'.repeat(STRICT_JSON_MAX_DEPTH + 1);
    expect(parseStrictJSON(deep)).toMatchObject({ ok: false, code: 'TOO_DEEP' });
    const allowed = '['.repeat(STRICT_JSON_MAX_DEPTH) + ']'.repeat(STRICT_JSON_MAX_DEPTH);
    expect(parseStrictJSON(allowed).ok).toBe(true);
  });
});

describe('isWellFormedUTF16', () => {
  it('finds lone surrogates', () => {
    expect(isWellFormedUTF16('a\u{1f3b5}b')).toBe(true);
    expect(isWellFormedUTF16('a\ud800')).toBe(false);
    expect(isWellFormedUTF16('\udc00a')).toBe(false);
  });
});
