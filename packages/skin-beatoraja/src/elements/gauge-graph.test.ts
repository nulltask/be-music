import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_GAUGE_MODE } from './gauge.ts';
import { normalizeBeatorajaGaugeGraphs, resolveBeatorajaGaugeGraphColors } from './gauge-graph.ts';

describe('normalizeBeatorajaGaugeGraphs', () => {
  it('keeps id + color list', () => {
    const out = normalizeBeatorajaGaugeGraphs([{ id: 'gaugegraph', color: ['ff8888', '442222', 'ff00ff', '440044'] }]);
    expect(out[0]).toMatchObject({
      id: 'gaugegraph',
      colors: ['ff8888', '442222', 'ff00ff', '440044'],
      ifCodes: [],
    });
  });

  it('drops non-string / empty entries from `color`', () => {
    const out = normalizeBeatorajaGaugeGraphs([{ id: 'gg', color: ['ff8888', 42, '', 'ff00ff', null] }]);
    expect(out[0]?.colors).toEqual(['ff8888', 'ff00ff']);
  });

  it('drops entries without an id', () => {
    const out = normalizeBeatorajaGaugeGraphs([{ color: ['x'] }, { id: 'ok' }]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: 'ok', colors: [], ifCodes: [] });
  });

  it('preserves ifCodes from `if`-gated entries', () => {
    const out = normalizeBeatorajaGaugeGraphs([{ if: [920], values: [{ id: 'gg' }] }]);
    expect(out[0]).toMatchObject({ id: 'gg', colors: [], ifCodes: [920] });
  });

  it('returns an empty array when input is missing or malformed', () => {
    expect(normalizeBeatorajaGaugeGraphs(undefined)).toEqual([]);
    expect(normalizeBeatorajaGaugeGraphs(null)).toEqual([]);
    expect(normalizeBeatorajaGaugeGraphs('nope')).toEqual([]);
  });

  it('parses 14 named per-gauge color fields with beatoraja defaults (audit 3.3)', () => {
    // Author-omitted fields fall back to beatoraja's `JSONSkin.GaugeGraph` declaration
    // defaults — the renderer can pick the matching pair without checking for undefined.
    const out = normalizeBeatorajaGaugeGraphs([{ id: 'gg' }]);
    expect(out[0]).toMatchObject({
      assistClearBGColor: '440044',
      assistAndEasyFailBGColor: '004444',
      grooveFailBGColor: '004400',
      grooveClearAndHardBGColor: '440000',
      exHardBGColor: '444400',
      hazardBGColor: '444444',
      assistClearLineColor: 'ff00ff',
      assistAndEasyFailLineColor: '00ffff',
      grooveFailLineColor: '00ff00',
      grooveClearAndHardLineColor: 'ff0000',
      exHardLineColor: 'ffff00',
      hazardLineColor: 'cccccc',
      borderlineColor: 'ff0000',
      borderColor: '440000',
    });
  });

  it('preserves authored color overrides verbatim', () => {
    const out = normalizeBeatorajaGaugeGraphs([
      { id: 'gg', grooveClearAndHardLineColor: 'abcdef', borderColor: '123456' },
    ]);
    expect(out[0]?.grooveClearAndHardLineColor).toBe('abcdef');
    expect(out[0]?.borderColor).toBe('123456');
    // Untouched fields keep their defaults.
    expect(out[0]?.exHardLineColor).toBe('ffff00');
  });
});

describe('resolveBeatorajaGaugeGraphColors', () => {
  const opaque = (color: number) => ({ color, alpha: 1 });

  it('takes four colours of `color[]` per kind of gauge, black where the list ends', () => {
    const color = Array.from({ length: 18 }, (_, index) => (index + 1).toString(16).padStart(6, '0'));
    const [graph] = normalizeBeatorajaGaugeGraphs([{ id: 'gg', color }]);
    expect(resolveBeatorajaGaugeGraphColors(graph!, BEATORAJA_GAUGE_MODE.EASY)).toEqual({
      borderLine: opaque(5),
      borderFill: opaque(6),
      line: opaque(7),
      fill: opaque(8),
    });
    expect(resolveBeatorajaGaugeGraphColors(graph!, BEATORAJA_GAUGE_MODE.EXCLASS)).toEqual({
      borderLine: opaque(17),
      borderFill: opaque(18),
      line: opaque(0),
      fill: opaque(0),
    });
  });

  it('takes the named colours without a list', () => {
    const [graph] = normalizeBeatorajaGaugeGraphs([{ id: 'gg' }]);
    expect(resolveBeatorajaGaugeGraphColors(graph!, BEATORAJA_GAUGE_MODE.NORMAL)).toEqual({
      borderLine: opaque(0xff0000),
      borderFill: opaque(0x440000),
      line: opaque(0x00ff00),
      fill: opaque(0x004400),
    });
    const [line, fill] = [opaque(0xff0000), opaque(0x440000)];
    const hard = { borderLine: line, borderFill: fill, line, fill };
    expect(resolveBeatorajaGaugeGraphColors(graph!, BEATORAJA_GAUGE_MODE.HARD)).toEqual(hard);
    expect(resolveBeatorajaGaugeGraphColors(graph!, BEATORAJA_GAUGE_MODE.CLASS)).toEqual(hard);
  });
});
