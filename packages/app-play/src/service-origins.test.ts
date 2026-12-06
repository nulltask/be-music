import { describe, expect, test } from 'vite-plus/test';
import { parseServiceOriginsMetaContent, serviceOriginsMetaContent } from './service-origins.ts';

describe('serviceOriginsMetaContent', () => {
  test('writes the set origins as JSON', () => {
    expect(
      serviceOriginsMetaContent({ dashboard: 'https://a.example', play: '', scoreboard: 'https://s.example' }),
    ).toBe('{"dashboard":"https://a.example","scoreboard":"https://s.example"}');
  });

  test('reads back what it wrote', () => {
    const origins = { dashboard: 'https://a.example', play: 'https://p.example', scoreboard: 'https://s.example' };
    expect(parseServiceOriginsMetaContent(serviceOriginsMetaContent(origins))).toEqual(origins);
  });
});

describe('parseServiceOriginsMetaContent', () => {
  test('reads nothing from a missing, malformed or foreign value', () => {
    for (const content of [null, undefined, '', '{', '[]', '"x"', 'null']) {
      expect(parseServiceOriginsMetaContent(content)).toEqual({});
    }
  });

  test('keeps only the known services with string values', () => {
    expect(
      parseServiceOriginsMetaContent('{"dashboard":1,"play":"https://p.example","donate":"https://d.example"}'),
    ).toEqual({ play: 'https://p.example' });
  });
});
