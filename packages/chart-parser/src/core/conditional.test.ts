import { describe, expect, test } from 'vite-plus/test';
import { resolveBMSControlFlow } from './index.ts';
import { parseBMS } from './parser.ts';

const CHART = [
  '#00111:01',
  '#CONDITIONAL 1.5',
  '#00211:AA',
  '#WHEN MISS>=100',
  '#00211:0202',
  '#ELSEWHEN GAUGE<30',
  '#00211:03',
  '#DEFAULT',
  '#00211:04',
  '#ENDCONDITIONAL',
  '#00311:05',
].join('\n');

const notes = (json: ReturnType<typeof parseBMS>): string[] =>
  json.events.map((event) => `${event.measure}:${event.channel}:${event.value}`);

describe('#CONDITIONAL', () => {
  test('keeps the block in bms.controlFlow, with the lines in it, and the lines outside it as events', () => {
    const json = parseBMS(CHART);
    expect(notes(json)).toEqual(['1:11:01', '3:11:05']);
    expect(json.bms.controlFlow.filter((entry) => entry.kind === 'directive')).toEqual([
      { kind: 'directive', command: 'CONDITIONAL', value: '1.5' },
      { kind: 'directive', command: 'WHEN', value: 'MISS>=100' },
      { kind: 'directive', command: 'ELSEWHEN', value: 'GAUGE<30' },
      { kind: 'directive', command: 'DEFAULT' },
      { kind: 'directive', command: 'ENDCONDITIONAL' },
    ]);
    expect(json.bms.controlFlow.filter((entry) => entry.kind === 'object')).toHaveLength(4);
    expect(json.metadata.extras).toEqual({});
  });

  test('resolves to the #DEFAULT content only', () => {
    const resolved = resolveBMSControlFlow(parseBMS(CHART));
    expect(notes(resolved)).toEqual(['1:11:01', '2:11:04', '3:11:05']);
    expect(resolved.bms.controlFlow).toEqual([]);
  });

  test('reports the branches it does not evaluate', () => {
    const resolved = resolveBMSControlFlow(parseBMS(CHART));
    expect(resolved.diagnostics).toEqual([
      expect.objectContaining({ code: 'unsupported-conditional', subject: '#CONDITIONAL' }),
    ]);
    const defaultOnly = resolveBMSControlFlow(parseBMS('#CONDITIONAL 1\n#DEFAULT\n#00111:01\n#ENDCONDITIONAL'));
    expect(defaultOnly.diagnostics).toBeUndefined();
    expect(notes(defaultOnly)).toEqual(['1:11:01']);
  });

  test('plays nothing of a block without #DEFAULT', () => {
    const resolved = resolveBMSControlFlow(
      parseBMS('#00111:01\n#CONDITIONAL 1\n#WHEN COMBO>=10\n#00211:02\n#ENDCONDITIONAL'),
    );
    expect(notes(resolved)).toEqual(['1:11:01']);
  });

  test('only the first #DEFAULT of a block is played', () => {
    const resolved = resolveBMSControlFlow(
      parseBMS('#CONDITIONAL 1\n#DEFAULT\n#00111:01\n#DEFAULT\n#00111:02\n#ENDCONDITIONAL'),
    );
    expect(notes(resolved)).toEqual(['1:11:01']);
  });

  test('sits inside #RANDOM branches and holds headers', () => {
    const json = parseBMS(
      [
        '#RANDOM 1',
        '#IF 1',
        '#CONDITIONAL 2',
        '#WHEN MISS>=1',
        '#TITLE when',
        '#DEFAULT',
        '#TITLE default',
        '#ENDCONDITIONAL',
        '#ENDIF',
      ].join('\n'),
    );
    expect(resolveBMSControlFlow(json, { random: () => 0 }).metadata.title).toBe('default');
  });
});
