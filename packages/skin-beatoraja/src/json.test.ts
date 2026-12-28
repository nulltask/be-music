import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';
import { copyJSON, parseBeatorajaSkinJSON, parseBeatorajaSkinJSONHeader, relaxBeatorajaJSON } from './json.ts';

const fixtureDir = resolve(dirname(fileURLToPath(import.meta.url)), '__fixtures__');
const readFixture = (name: string): string => readFileSync(resolve(fixtureDir, name), 'utf-8');

describe('copyJSON', () => {
  it('copies every level and shares none, a field named __proto__ too', () => {
    const value = JSON.parse('{"a":[1,{"b":null}],"c":{"d":"e"},"__proto__":{"f":[true]}}') as Record<string, unknown>;
    const copy = copyJSON(value);
    expect(JSON.stringify(copy)).toBe(JSON.stringify(value));
    expect(Object.getPrototypeOf(copy)).toBe(Object.prototype);
    expect(copy).not.toBe(value);
    expect(copy.a).not.toBe(value.a);
    expect((copy.a as unknown[])[1]).not.toBe((value.a as unknown[])[1]);
    expect(copy.c).not.toBe(value.c);
  });
});

describe('relaxBeatorajaJSON — trailing commas', () => {
  it('drops trailing commas before ] and }', () => {
    expect(relaxBeatorajaJSON('[1,2,3,]')).toBe('[1,2,3]');
    expect(relaxBeatorajaJSON('{ "a": 1, "b": 2, }')).toBe('{ "a": 1, "b": 2 }');
  });

  it('preserves commas inside strings', () => {
    expect(relaxBeatorajaJSON('"a,b"')).toBe('"a,b"');
    expect(relaxBeatorajaJSON('"a,]"')).toBe('"a,]"');
  });

  it('handles escaped quotes within strings', () => {
    expect(relaxBeatorajaJSON('"a\\",]"')).toBe('"a\\",]"');
  });

  it('keeps formatting whitespace adjacent to closer', () => {
    expect(relaxBeatorajaJSON('[1,\n  2,\n]')).toBe('[1,\n  2\n]');
  });
});

describe('relaxBeatorajaJSON — doubled-open brace typo', () => {
  it('elides the leading `{` from a `{{...}}` literal (libgdx typo)', () => {
    // Note: only the OPEN is doubled in beatoraja's `play5.json` author typo. The matching close is
    // single — `}}` at the line end closes the value object + the enclosing entry object, not the
    // typo + value. Eliding only the leading open keeps the close braces correctly balanced.
    const before = '[{"if": [920], "value": {{"x":20, "y":140}}]';
    const after = relaxBeatorajaJSON(before);
    expect(JSON.parse(after)).toEqual([{ if: [920], value: { x: 20, y: 140 } }]);
  });

  it('reproduces the play5.json line-307 shape exactly', () => {
    const before = '[{"if": [920], "value": {{"x":20, "y":140, "w":300, "h":1, "r":64, "g":192, "b":192}}]';
    const after = relaxBeatorajaJSON(before);
    expect(JSON.parse(after)).toEqual([{ if: [920], value: { x: 20, y: 140, w: 300, h: 1, r: 64, g: 192, b: 192 } }]);
  });

  it('does not touch ordinary nested objects', () => {
    const before = '{"a": {"b": {"c": 1}}}';
    expect(relaxBeatorajaJSON(before)).toBe(before);
  });
});

describe('relaxBeatorajaJSON — missing commas', () => {
  it('inserts a comma between adjacent objects on separate lines', () => {
    expect(relaxBeatorajaJSON('[{"a":1}\n{"b":2}]')).toBe('[{"a":1},\n{"b":2}]');
  });

  it('inserts a comma between adjacent arrays', () => {
    expect(relaxBeatorajaJSON('[[1,2]\n[3,4]]')).toBe('[[1,2],\n[3,4]]');
  });

  it('handles the play24.json line-715 shape (`}]}\\n\\t{...}`)', () => {
    const before = '[{"id":15,"dst":[{"x":56,"h":6}\n]}\n\t{"id":"notes"}]';
    const after = relaxBeatorajaJSON(before);
    expect(JSON.parse(after)).toEqual([{ id: 15, dst: [{ x: 56, h: 6 }] }, { id: 'notes' }]);
  });

  it('does not insert a comma when the next non-whitespace character is itself a closer', () => {
    expect(relaxBeatorajaJSON('{"a":[1,2]}')).toBe('{"a":[1,2]}');
  });

  it('does not touch closers that end the document', () => {
    expect(relaxBeatorajaJSON('[1,2]\n  ')).toBe('[1,2]\n  ');
  });
});

describe('relaxBeatorajaJSON — comments', () => {
  it('drops line and block comments, and the comma one of them hides', () => {
    const before = '{\n// {"id":1},\n"a":[1, 2, // last\n], /* "b": 2,\n*/ "c": 3, // end\n}';
    expect(JSON.parse(relaxBeatorajaJSON(before))).toEqual({ a: [1, 2], c: 3 });
  });

  it('sees a missing comma through a comment', () => {
    expect(JSON.parse(relaxBeatorajaJSON('[{"a":1} // one\n{"b":2}]'))).toEqual([{ a: 1 }, { b: 2 }]);
  });

  it('keeps comment markers inside strings, and takes an unclosed block comment to the end', () => {
    expect(relaxBeatorajaJSON('["//a", "/*b*/", "http://c"]')).toBe('["//a", "/*b*/", "http://c"]');
    expect(JSON.parse(relaxBeatorajaJSON('[1] /* tail'))).toEqual([1]);
  });
});

describe('parseBeatorajaSkinJSON — what libGDX accepts', () => {
  const parse = (text: string): unknown => parseBeatorajaSkinJSON(text);

  it('quotes bare keys and values', () => {
    expect(parse('{type: 5, name: my skin, "path": a/b.png, on: true, none: null}')).toEqual({
      type: 5,
      name: 'my skin',
      path: 'a/b.png',
      on: true,
      none: null,
    });
  });

  it('reads the numbers JSON rejects', () => {
    expect(parse('{"a": 007, "b": +1, "c": .5, "d": 2., "e": -0.5}')).toEqual({ a: 7, b: 1, c: 0.5, d: 2, e: -0.5 });
  });

  it('takes a line break as a comma', () => {
    expect(parse('{\n"a": 1\n"b": "x"\n"c": [1\n2]\n}')).toEqual({ a: 1, b: 'x', c: [1, 2] });
  });

  it('keeps raw line breaks and tabs in strings', () => {
    expect(parse('{"a": "x\ty\nz"}')).toEqual({ a: 'x\ty\nz' });
  });

  it('still reports a broken document', () => {
    expect(() => parse('{"a": [1, 2}')).toThrow(SyntaxError);
  });
});

describe('parseBeatorajaSkinJSON', () => {
  it('parses a minimal JSON skin tree', () => {
    const skin = parseBeatorajaSkinJSON(
      JSON.stringify({
        type: 5,
        name: 'demo',
        w: 1280,
        h: 720,
        source: [{ id: 0, path: 'system.png' }],
        image: [{ id: 0, src: 0, x: 0, y: 0, w: 8, h: 8 }],
      }),
    );
    expect(skin.type).toBe(5);
    expect(skin.name).toBe('demo');
    expect(Array.isArray(skin.source)).toBe(true);
    expect(Array.isArray(skin.image)).toBe(true);
  });

  it('survives trailing commas the reference theme actually uses', () => {
    const text = '{"type":1,"name":"x","w":1,"h":2,"property":[{"name":"P","item":[{"name":"A","op":1},]}]}';
    const skin = parseBeatorajaSkinJSON(text);
    expect(skin.property?.[0]?.item).toEqual([{ name: 'A', op: 1 }]);
  });

  it('parses the bundled beatoraja default play24.json (uses missing-comma + trailing-comma quirks)', () => {
    const skin = parseBeatorajaSkinJSON(readFixture('play24.json'));
    expect(skin.type).toBe(16);
    expect(skin.w).toBe(1280);
    expect(skin.h).toBe(720);
    expect(Array.isArray(skin.image)).toBe(true);
    expect(Array.isArray(skin.destination)).toBe(true);
  });

  it('parses the bundled beatoraja default play5.json (uses the `{{...}}` doubled-brace typo)', () => {
    const skin = parseBeatorajaSkinJSON(readFixture('play5.json'));
    expect(skin.type).toBe(1);
    expect(skin.w).toBe(1280);
    expect(skin.h).toBe(720);
    expect(Array.isArray(skin.destination)).toBe(true);
  });

  it('parses the bundled beatoraja default select.json', () => {
    const skin = parseBeatorajaSkinJSON(readFixture('select.json'));
    expect(skin.type).toBe(5);
  });

  it('exposes header fields without bringing along element arrays', () => {
    const text = JSON.stringify({
      type: 5,
      name: 'demo',
      w: 1280,
      h: 720,
      source: [{ id: 0, path: 'a.png' }],
      destination: [{ id: 1, dst: [{ time: 0, x: 0, y: 0 }] }],
    });
    const header = parseBeatorajaSkinJSONHeader(text);
    expect(header.type).toBe(5);
    expect(header.name).toBe('demo');
    // `destination` etc. should not be on the header surface.
    expect((header as unknown as Record<string, unknown>).destination).toBeUndefined();
  });
});

describe('relaxBeatorajaJSON — run copying', () => {
  // The character-by-character relaxer the run-copying one replaced, kept as the reference.
  const reference = (source: string): string => {
    const peek = (from: number): number => {
      for (let i = from; i < source.length; i += 1) if (!' \t\n\r'.includes(source[i]!)) return i;
      return -1;
    };
    let result = '';
    let inString = false;
    let escape = false;
    for (let i = 0; i < source.length; i += 1) {
      const ch = source[i]!;
      if (inString) {
        result += ch;
        if (escape) escape = false;
        else if (ch === '\\') escape = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      const next = peek(i + 1);
      const after = next === -1 ? '' : source[next]!;
      if (ch === ',' && (after === ']' || after === '}')) continue;
      if (ch === '{' && after === '{') continue;
      result += ch;
      if ((ch === '}' || ch === ']') && /^[{["0-9+\-a-zA-Z]$/u.test(after)) result += ',';
    }
    return result;
  };

  it('matches the character-by-character relaxer', () => {
    const pieces = ['{', '}', '[', ']', ',', ' ', '\n', '"a', '\\"', '"', '1', '-2', 'true', ':', '{{', ',]', '}\n{'];
    let seed = 7;
    const random = (): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    for (let round = 0; round < 2000; round += 1) {
      let text = '';
      const count = 1 + Math.floor(random() * 30);
      for (let index = 0; index < count; index += 1) text += pieces[Math.floor(random() * pieces.length)];
      expect(relaxBeatorajaJSON(text)).toBe(reference(text));
    }
  });

  it('returns well-formed JSON unchanged', () => {
    const text = '{"a": [1, 2, {"b": "c,]"}], "d": "\\"}"}';
    expect(relaxBeatorajaJSON(text)).toBe(text);
  });
});

describe('parseBeatorajaSkinJSON — text encoding', () => {
  it('reads a Shift_JIS skin, whose characters may end in a backslash byte', () => {
    // 0x95 0x5c is \u8868: read as UTF-8, its second byte escapes the closing quote.
    const bytes = Uint8Array.from([...new TextEncoder().encode('{"name":"'), 0x95, 0x5c, 0x22, 0x7d]);
    expect(parseBeatorajaSkinJSON(bytes)).toEqual({ name: '\u8868' });
  });

  it('reads a UTF-8 skin, with or without a byte order mark', () => {
    const encode = (text: string) => new TextEncoder().encode(text);
    expect(parseBeatorajaSkinJSON(encode('{"name":"\u8868"}'))).toEqual({ name: '\u8868' });
    expect(parseBeatorajaSkinJSON(encode('\ufeff{"name":"\u8868"}'))).toEqual({ name: '\u8868' });
  });
});
