import { readdir, readFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vite-plus/test';
import {
  collectBmsWAVPlaybackModifiers,
  collectBmsWAVVolumeMultipliers,
  eventToBeat,
  isBmsBGMVolumeChangeChannel,
  isBMSKeyVolumeChangeChannel,
  isPlayLaneSoundChannel,
  isPlayableChannel,
  isSampleTriggerChannel,
  parseBmsARGB,
  parseBmsBGA,
  parseBMSDynamicVolumeGain,
  parseBMSExBMP,
  parseBMSExWAV,
  parseBmsWAVCmd,
  planBMDSynthesis,
  resolveBMSLongNotes,
  resolveBmsWAVResources,
  resolveChart,
  resolveChartPlayVariant,
  resolveLNOBJLongNotes,
  type ChartPlayVariant,
} from '../../chart-model/src/index.ts';
import { parseChartFile, resolveBMSControlFlow, resolveBMSControlFlowWithDraws } from './index.ts';

/**
 * Tests for the shared chart corpus in `test/fixtures`.
 *
 * Every fixture in that directory is meant to exercise one coherent feature cluster end to end. The per-function unit
 * tests next to each source file stay inline — they need many tiny variations of one input, and a file per case would
 * hide the assertion. What they cannot show is whether a real chart file, parsed off disk, still carries payloads the
 * feature's own parser accepts. That is what lives here, so a fixture that drifts away from the code fails a test
 * instead of quietly rotting.
 */

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const fixtureDir = resolve(rootDir, 'test/fixtures');
const fixture = (name: string) => resolve(fixtureDir, name);

const CHART_EXTENSIONS = new Set(['.bms', '.bme', '.bml', '.pms', '.bmd', '.bmson']);

describe('test/fixtures corpus', () => {
  test('every chart fixture parses off disk', async () => {
    const entries = await readdir(fixtureDir);
    const charts = entries.filter((entry) => CHART_EXTENSIONS.has(extname(entry).toLowerCase())).sort();

    // Guards against the directory being silently emptied / renamed out from under this suite.
    expect(charts.length).toBeGreaterThanOrEqual(18);

    for (const name of charts) {
      const json = await parseChartFile(fixture(name));
      expect(json.sourceFormat, name).toBe(extname(name).toLowerCase() === '.bmson' ? 'bmson' : 'bms');
      expect(json.metadata.title, name).not.toBe('');
      expect(json.metadata.bpm, name).toBeGreaterThan(0);

      // A chart whose objects all live inside control-flow blocks (control-flow-random-demo.bms) has no top-level
      // events, so the playable-content check has to run against the resolved chart. Resolving also catches the
      // failure mode that motivated this test: an unbalanced `#RANDOM` / `#SWITCH` scope swallows every line below
      // it, which leaves a chart that parses cleanly and plays nothing.
      const resolved =
        json.sourceFormat === 'bms' && json.bms.controlFlow.length > 0
          ? resolveBMSControlFlow(json, { random: () => 0 })
          : json;
      expect(resolved.events.length, name).toBeGreaterThan(0);
    }
  });

  test('lane-mode fixtures cover every ChartPlayVariant the resolver can return', async () => {
    // One fixture per branch of `resolveChartPlayVariant`. The resolver's own unit tests drive synthetic channel lists;
    // this table proves a real chart authored the channels that branch actually needs.
    const cases: ReadonlyArray<{ file: string; expected: ChartPlayVariant }> = [
      { file: '5key-sp.bms', expected: '5' },
      { file: 'ln-mode-1-long-note.bms', expected: '7' },
      { file: '9key-all-keys-quarter.pms', expected: '9' },
      { file: 'ln-9key-popn.bms', expected: '9' },
      { file: '10key-dp.bms', expected: '10' },
      { file: 'lane-order-test.bms', expected: '14' },
      { file: '24key-keyboard-sp.bme', expected: '24' },
      { file: '48key-keyboard-dp.bme', expected: '48' },
    ];

    const resolved = new Set<ChartPlayVariant>();
    for (const { file, expected } of cases) {
      const json = await parseChartFile(fixture(file));
      expect(resolveChartPlayVariant({ chartPath: fixture(file), events: json.events, bms: json.bms }), file).toBe(
        expected,
      );
      resolved.add(expected);
    }

    expect([...resolved].sort()).toEqual(['10', '14', '24', '48', '5', '7', '9']);
  });

  test('extended-directives.bms carries payloads every #directive value parser accepts', async () => {
    const json = await parseChartFile(fixture('extended-directives.bms'));

    // `#EXWAVxx <flags> <params> <filename>` — flags are matched positionally, in any order.
    expect(parseBMSExWAV(json.bms.exWAV['01'] ?? '')).toEqual({
      pan: 1024,
      volumeMillibels: -200,
      frequencyHz: 48_000,
      filename: 'sample.wav',
    });
    expect(parseBMSExWAV(json.bms.exWAV['02'] ?? '')).toMatchObject({
      volumeMillibels: -600,
      pan: -500,
      filename: 'branch.wav',
    });
    // An explicitly authored 0 cB is unity, and must stay distinguishable from an unauthored flag.
    const unity = parseBMSExWAV(json.bms.exWAV['03'] ?? '');
    expect(unity?.volumeMillibels).toBe(0);
    expect(unity?.pan).toBeUndefined();

    // `#EXBMPxx a,r,g,b,filename`
    expect(parseBMSExBMP(json.bms.exBMP['01'] ?? '')).toMatchObject({
      filename: 'bga-base.bmp',
      argb: { a: 255, r: 0, g: 0, b: 0 },
    });
    expect(parseBMSExBMP(json.bms.exBMP['02'] ?? '')?.argb).toEqual({ a: 128, r: 255, g: 255, b: 255 });

    // `#ARGBxx` in both accepted spellings — AARRGGBB hex and comma-separated decimal.
    expect(parseBmsARGB(json.bms.argb['01'] ?? '')).toEqual({ a: 255, r: 0, g: 0, b: 0 });
    expect(parseBmsARGB(json.bms.argb['02'] ?? '')).toEqual({ a: 128, r: 255, g: 0, b: 0 });

    // `#BGAxx YY x1 y1 x2 y2 dx dy` sub-region crops.
    expect(parseBmsBGA(json.bms.bga['05'] ?? '')).toEqual({
      sourceBMP: '01',
      sx: 0,
      sy: 0,
      ex: 256,
      ey: 256,
      dx: 0,
      dy: 0,
    });
    expect(parseBmsBGA(json.bms.bga['06'] ?? '')).toMatchObject({ sourceBMP: '02', sx: 64, sy: 32, dx: 16, dy: 8 });

    // `#SWBGAxx` stays raw; `parseBMSKeyBoundBGA` reads the standard A5 grammar.
    expect(json.bms.swBGA['01']).toBeDefined();

    // One `#WAVCMD pp xx vv` line per parameter byte.
    const wavCmds = json.bms.wavCmds.map((line) => parseBmsWAVCmd(line));
    expect(wavCmds).toEqual([
      { param: 'volume', slot: '01', value: 64 },
      { param: 'pitch', slot: '02', value: 12 },
      { param: 'duration', slot: '03', value: 1024 },
    ]);

    // `#EXRANKxx` percentages cued from channel A0, `#CHANGEOPTIONxx` from channel A6.
    expect(json.resources.exRank['01']).toBe('48');
    expect(json.resources.exRank['02']).toBe('150');
    expect(json.bms.changeOption['01']).toBe('MIRROR');
    const cueChannels = json.events.filter((event) => event.channel === 'A0' || event.channel === 'A6');
    expect(cueChannels.map((event) => event.value).sort()).toEqual(['01', '01', '02', '02']);
    // Rank and option cues never trigger the WAV slot with the same ID.
    expect(isSampleTriggerChannel('A0')).toBe(false);
    expect(isSampleTriggerChannel('A6')).toBe(false);

    expect(json.bms.stp).toEqual(['001.500', '002.250']);
  });

  test('scroll-speed-gimmick.bms authors every timing and drawing gimmick channel', async () => {
    const json = await parseChartFile(fixture('scroll-speed-gimmick.bms'));

    expect(json.resources.scroll).toEqual({ '01': 1, '02': 0.5, '03': 0, '04': -1, '05': 2 });
    expect(json.resources.speed).toEqual({ '01': 1, '02': 0.5, '03': 2 });
    expect(json.resources.bpm).toEqual({ '01': 60, '02': 240, '03': 90.5 });
    expect(json.resources.stop).toEqual({ '01': 48, '02': 192 });
    expect(json.measures).toContainEqual({ index: 3, length: 0.75 });
    expect(json.measures).toContainEqual({ index: 4, length: 1.5 });

    const channels = new Set(json.events.map((event) => event.channel));
    for (const channel of ['03', '08', '09', 'SC', 'SP']) {
      expect(channels.has(channel), channel).toBe(true);
    }

    // The scroll / speed reference channels must never reach the audio path.
    for (const channel of ['SC', 'SP']) {
      expect(isSampleTriggerChannel(channel)).toBe(false);
    }

    // Measure 6 is the compatibility corner: `#SCROLL 0` followed by a negative value.
    const measure6Scroll = json.events
      .filter((event) => event.measure === 6 && event.channel === 'SC')
      .map((event) => json.resources.scroll[event.value]);
    expect(measure6Scroll).toEqual([0, -1]);
  });

  test('bus-volume-channels.bms drives the 97 / 98 volume buses without triggering samples', async () => {
    const json = await parseChartFile(fixture('bus-volume-channels.bms'));

    const bgm = json.events.filter((event) => isBmsBGMVolumeChangeChannel(event.channel));
    const key = json.events.filter((event) => isBMSKeyVolumeChangeChannel(event.channel));
    expect(bgm.length).toBeGreaterThan(0);
    expect(key.length).toBeGreaterThan(0);

    for (const event of [...bgm, ...key]) {
      // A volume change must not sound, and every authored token must decode to a usable gain.
      expect(isSampleTriggerChannel(event.channel), event.channel).toBe(false);
      expect(parseBMSDynamicVolumeGain(event.value), `${event.channel}:${event.value}`).toBeGreaterThan(0);
    }

    // `FF` is unity and `01` is the quietest audible step, so the authored range spans the whole bus.
    const gains = bgm.map((event) => parseBMSDynamicVolumeGain(event.value) ?? Number.NaN);
    expect(Math.max(...gains)).toBeCloseTo(1, 9);
    expect(Math.min(...gains)).toBeCloseTo(0x01 / 0xff, 9);

    // Measure 3 moves both buses on the same beat.
    const measure3 = json.events.filter((event) => event.measure === 3 && event.channel.startsWith('9'));
    expect(new Set(measure3.map((event) => event.channel))).toEqual(new Set(['97', '98']));
  });

  test('base62-ids.bms keeps upper and lower case object IDs apart', async () => {
    const json = await parseChartFile(fixture('base62-ids.bms'));

    expect(json.idBase).toBe(62);
    expect(json.resources.wav['0a']).toBe('sample.wav');
    expect(json.resources.wav['0A']).toBe('branch.wav');
    expect(json.resources.wav['0z']).toBe('right.wav');
    expect(json.resources.wav['0Z']).toBe('wrong.wav');
    expect(json.bms.lnObjs).toEqual(['zz']);

    // Channel-stream tokens keep their case too, so the four slots stay four distinct samples.
    const lane = json.events.filter((event) => event.measure === 0 && event.channel === '11');
    expect(lane.map((event) => event.value)).toEqual(['0a', '0A', '0z', '0Z']);

    // The LN end marker is the lower case `zz`; folding it to `ZZ` would stop it matching `#LNOBJ`.
    const lnMeasure = json.events.filter((event) => event.measure === 2 && event.channel === '11');
    expect(lnMeasure.map((event) => event.value)).toEqual(['0a', 'zz']);

    // An indexed header declared inside a `#RANDOM` / `#IF` block is captured rather than applied, so the case-
    // preserving path has to survive the control-flow replay too.
    const captured = json.bms.controlFlow.find((entry) => entry.kind === 'header' && entry.commandRaw === 'WAV0b');
    expect(captured).toBeDefined();
    const resolved = resolveBMSControlFlow(json, { random: () => 0 });
    expect(resolved.resources.wav['0b']).toBe('wrong.wav');
    expect(resolved.events.some((event) => event.measure === 3 && event.value === '0b')).toBe(true);
  });

  test('invisible-notes.bms sounds 3x / 4x lanes without making them playable', async () => {
    const json = await parseChartFile(fixture('invisible-notes.bms'));

    const invisible = json.events.filter((event) => /^[34]/.test(event.channel));
    expect(invisible.length).toBeGreaterThan(0);
    for (const event of invisible) {
      expect(isPlayLaneSoundChannel(event.channel), event.channel).toBe(true);
      expect(isPlayableChannel(event.channel), event.channel).toBe(false);
      expect(isSampleTriggerChannel(event.channel), event.channel).toBe(true);
    }

    // The 2P-side invisible channels make it a double-play chart, as LR2 and beatoraja read it.
    expect(invisible.some((event) => event.channel.startsWith('4'))).toBe(true);
    expect(
      resolveChartPlayVariant({
        chartPath: fixture('invisible-notes.bms'),
        events: json.events,
        bms: json.bms,
      }),
    ).toBe('14');

    // Measure 3 is invisible-only: the lane keeps its sample assignment while nothing is judged.
    const measure3 = json.events.filter((event) => event.measure === 3);
    expect(measure3.length).toBeGreaterThan(0);
    expect(measure3.every((event) => !isPlayableChannel(event.channel))).toBe(true);
  });

  test('lntype2-long-note.bms expands continuous runs into long notes', async () => {
    const json = await parseChartFile(fixture('lntype2-long-note.bms'));
    expect(json.bms.lnType).toBe(2);

    const resolved = resolveBMSLongNotes(json);
    const byLane = new Map<string, typeof resolved.notes>();
    for (const note of resolved.notes) {
      byLane.set(note.channel, [...(byLane.get(note.channel) ?? []), note]);
    }

    // Measure 1 — one run of four eighth-note slots on lane 1: beat 0 to beat 2.
    const lane1 = byLane.get('11') ?? [];
    expect(lane1).toHaveLength(1);
    expect(lane1[0]?.beat).toBeCloseTo(4, 6);
    expect(lane1[0]?.endBeat).toBeCloseTo(6, 6);

    // Measure 2 — two runs separated by an empty slot must stay two long notes.
    expect(byLane.get('13')).toHaveLength(2);

    // Measures 3-4 — a run across the measure boundary is one long note.
    const lane5 = byLane.get('15') ?? [];
    expect(lane5).toHaveLength(1);
    expect(lane5[0]?.beat).toBeCloseTo(15, 6);
    expect(lane5[0]?.endBeat).toBeCloseTo(17, 6);

    // Every token after a run's first is a continuation and must not trigger a keysound.
    expect(resolved.suppressedTriggerEvents.size).toBe(8);
    expect(resolveChart(json).sampleTriggers).toHaveLength(16);
    for (const note of resolved.notes) {
      expect(resolved.suppressedTriggerEvents.has(note.event)).toBe(false);
    }
  });

  test('bmson-mine-key-channels.bmson reads mine_channels as mines, key_channels as invisible notes, and keeps the LN extensions', async () => {
    const json = await parseChartFile(fixture('bmson-mine-key-channels.bmson'));

    expect(json.metadata.lnMode).toBe(2);
    expect(json.bmson.info.modeHint).toBe('beat-7k');

    // beatoraja semantics: `mine_channels` notes are mines (`Dx` / `Ex`) with a per-note `damage`, and `key_channels`
    // notes are hidden notes (`3x` / `4x`), both through the `mode_hint` lane map the playable notes use:
    // x=1 → 11, x=2 → 12, x=6 → 18, x=8 → scratch 16.
    const mines = json.events.filter((event) => /^[DE]/.test(event.channel));
    expect(mines.map((event) => event.channel)).toEqual(['D1', 'D8', 'D6']);
    expect(mines.map((event) => event.bmson?.damage)).toEqual([0, 50, 100]);
    const invisible = json.events.filter((event) => /^[34]/.test(event.channel));
    expect(invisible.map((event) => [event.channel, event.value, event.bmson])).toEqual([
      ['32', '03', undefined],
      ['36', '03', undefined],
    ]);

    // WAV slots follow beatoraja's order: `sound_channels`, then `key_channels`, then `mine_channels`.
    expect(json.resources.wav['03']).toBe('hidden.wav');
    expect(json.resources.wav['04']).toBe('wrong.wav');

    // `notes[].t` survives only on long notes (`l > 0`).
    const withNoteType = json.events.filter((event) => event.bmson?.t !== undefined);
    expect(withNoteType.length).toBeGreaterThan(0);
    for (const event of withNoteType) {
      expect(event.bmson?.l ?? 0).toBeGreaterThan(0);
    }
  });

  test('nonpositive-bpm.bms keeps its usable tempo points and drops the rest', async () => {
    const json = await parseChartFile(fixture('nonpositive-bpm.bms'));

    // Zero and negative slots are stored verbatim — the parser's job is to report what the chart says.
    expect(json.resources.bpm).toEqual({ '01': 130, '02': 0, '03': -65 });

    // All four channel-08 references survive parsing, including the one pointing at an undefined slot.
    const tempoRefs = json.events.filter((event) => event.channel === '08');
    expect(tempoRefs.map((event) => event.value)).toEqual(['01', '02', '03', 'ZZ']);
    expect(json.resources.bpm.ZZ).toBeUndefined();

    // Notes keep playing on every lane through the bad changes, so a consumer that skips the unusable tempo points
    // still has a chart to render rather than an empty one.
    for (const measure of [0, 1, 2, 3, 4, 5]) {
      expect(
        json.events.some((event) => event.measure === measure && event.channel === '11'),
        `measure ${measure}`,
      ).toBe(true);
    }
  });

  test('7key-longnote.bml parses and classifies like any other BMS chart', async () => {
    // The `.bml` extension carries no parsing rule of its own, so the point is that a real file with that extension
    // reaches the same place a `.bme` chart would.
    const json = await parseChartFile(fixture('7key-longnote.bml'));

    expect(json.sourceFormat).toBe('bms');
    expect(json.metadata.title).toBe('7 KEY Long Note (BML)');
    expect(json.bms.lnObjs).toContain('ZZ');
    expect(
      resolveChartPlayVariant({ chartPath: fixture('7key-longnote.bml'), events: json.events, bms: json.bms }),
    ).toBe('7');

    // The long notes are real head/tail pairs, not stray markers: every head maps to an end beat, and every `ZZ`
    // object is claimed as the end of one of them.
    const resolved = resolveLNOBJLongNotes(json);
    expect(resolved.startToEndBeat.size).toBeGreaterThan(0);
    expect(resolved.endEvents.size).toBe(resolved.startToEndBeat.size);
    for (const [head, endBeat] of resolved.startToEndBeat) {
      expect(endBeat, `${head.measure}:${head.channel}`).toBeGreaterThan(eventToBeat(json, head));
    }
  });

  test('measure-length.bms shortens a single measure', async () => {
    const json = await parseChartFile(fixture('measure-length.bms'));

    expect(json.measures).toEqual([{ index: 1, length: 0.5 }]);
    // One note per measure across three measures, so the shortened middle measure is visible as timing, not as data.
    expect(json.events.filter((event) => event.channel === '11')).toHaveLength(3);
  });

  test('control-flow-random-demo.bms resolves every branch shape it authors', async () => {
    const parsed = await parseChartFile(fixture('control-flow-random-demo.bms'));

    // Unresolved, the chart carries the control-flow commands rather than the branch bodies' objects.
    expect(parsed.bms.controlFlow.length).toBeGreaterThan(0);

    // `#RANDOM 1` / `#SWITCH 1` — the lowest branch of every block.
    const first = resolveBMSControlFlow(parsed, { random: () => 0 });
    expect(first.metadata.title).toBe('Control Flow Random Demo [A]');
    expect(first.events.some((event) => event.measure === 4 && event.channel === '11')).toBe(true);

    // The top branch of every block. `#RANDOM 2` selects the `#ELSE` body, which retitles the chart.
    const last = resolveBMSControlFlow(parsed, { random: () => 0.999_999_9 });
    expect(last.metadata.title).toBe('Control Flow Random Demo [B]');
    expect(last.events.some((event) => event.measure === 0 && event.channel === '29')).toBe(true);
    expect(last.events.some((event) => event.measure === 12 && event.channel === '16')).toBe(true);

    // Resolution is exclusive: an object from the branch that was not taken never survives.
    expect(first.events.some((event) => event.measure === 0 && event.channel === '29')).toBe(false);
    expect(last.events.some((event) => event.measure === 4 && event.channel === '11')).toBe(false);
  });

  test('kaleidbeat-frog-song.bmd plays nothing but synthesizer definitions, drum kit included', async () => {
    const json = await parseChartFile(fixture('kaleidbeat-frog-song.bmd'));

    expect(json.bms.bmd).toBe(true);
    // Base 62 without `#BASE 62`: the half note `0A` and the eighth note `0a` are different slots.
    expect(json.resources.wav['0A']).toBe('P0 N60 V100 G96 E0=127,96=40');
    expect(json.resources.wav['0a']).toBe('P0 N60 V90 G24');
    // `;` comments are cut from a definition.
    expect(json.resources.wav.D3).toBe('D N42 V70 A80');

    const resolved = resolveChart(json);
    const plan = planBMDSynthesis(resolved)!;
    // Every object that plays a sample plays a definition: the chart names no audio file.
    expect(plan.renderByEvent.size).toBe(resolved.sampleTriggers.length);
    expect(plan.renders.some((render) => render.soundFont !== undefined)).toBe(false);
    // Sixteen slots at one BPM are sixteen sounds: six quarter notes, two half notes, four eighth notes, four drums.
    expect(plan.renders).toHaveLength(16);
    const drums = plan.renders.filter((render) => render.definition.drum);
    expect(drums.map((render) => render.definition.note).sort((a, b) => a - b)).toEqual([36, 38, 42, 49]);
    expect(drums.every((render) => render.definition.gate === undefined)).toBe(true);
    // The drum kit is BGM: object data with spaces in it still places a hit on every beat.
    const kicks = resolved.sampleTriggers.filter((trigger) => trigger.sampleKey === 'D1');
    expect(kicks).toHaveLength(16);
    expect(kicks.every((trigger) => trigger.channel === '01')).toBe(true);
  });

  test('bolero.bmd plays the full score, with the modulation the score asks for', async () => {
    const json = await parseChartFile(fixture('bolero.bmd'));

    expect(json.bms.bmd).toBe(true);
    // A count-in and the 340 bars of the score, every one in 3/4.
    expect(json.measures.length).toBe(341);
    expect(json.measures.every((measure) => measure.length === 0.75)).toBe(true);

    const resolved = resolveChart(json);
    const plan = planBMDSynthesis(resolved)!;
    expect(plan.renderByEvent.size).toBe(resolved.sampleTriggers.length);
    expect(plan.renders.some((render) => render.soundFont !== undefined)).toBe(false);

    const definitions = plan.renders.map((render) => render.definition);
    // The trombone slides of the coda bend up into their notes, the last one a tritone.
    const slides = definitions.filter((definition) => definition.pitchBend !== undefined);
    expect(slides.length).toBeGreaterThan(0);
    expect(
      slides.every((definition) => definition.pitchBend![0]![1] < 0 && definition.pitchBend!.at(-1)![1] === 0),
    ).toBe(true);
    expect(slides.some((definition) => definition.pitchBend![0]![1] === -600)).toBe(true);
    // The crescendo before the return to C rises on the volume curve.
    expect(definitions.some((definition) => definition.expression?.at(-1)?.[1] === 127)).toBe(true);
    // Every section keeps its seat on the stage.
    expect(definitions.every((definition) => typeof definition.pan === 'number')).toBe(true);
    // Vibrato, and reverb and chorus sends.
    const controllers = new Set(definitions.flatMap((definition) => Object.keys(definition.controllers ?? {})));
    expect([...controllers].sort()).toEqual(['1', '91', '93']);
    // The unrendered vibrato curve is left out.
    expect(definitions.every((definition) => definition.modulation === undefined)).toBe(true);

    // The melody plays on the seven keys; the rest of the orchestra plays as BGM.
    const lanes = new Set(resolved.sampleTriggers.filter((trigger) => trigger.channel !== '01').map((t) => t.channel));
    expect([...lanes].sort()).toEqual(['11', '12', '13', '14', '15', '18', '19']);
  });

  test.each(['prismatic-toybox', 'coat-check'])(
    '%s names only files that are in its folder, and uses all of them',
    async (name) => {
      const song = fixture(name);
      const inFolder = await readdir(song);
      const files = inFolder.filter((file) => extname(file) !== '.bmd');

      const named = new Set<string>();
      for (const chart of inFolder.filter((file) => extname(file) === '.bmd')) {
        const json = await parseChartFile(resolve(song, chart));
        const source = await readFile(resolve(song, chart), 'utf8');
        for (const file of [
          ...Object.values(resolveBmsWAVResources(json)).filter((value) => extname(value) === '.ogg'),
          ...Object.values(json.resources.bmp),
          ...[...source.matchAll(/^#[A-Z]+ (\S+\.(?:png|ogg))\s*$/gm)].map((match) => match[1]!),
        ]) {
          named.add(file);
        }
      }
      expect([...named].sort()).toEqual(files.sort());
    },
  );

  describe('prismatic-toybox/prismatic-toybox.bmd', () => {
    const song = fixture('prismatic-toybox');
    const parse = () => parseChartFile(resolve(song, 'prismatic-toybox.bmd'));

    test('mixes sound files with definitions that use every letter of a synthesizer note', async () => {
      const json = await parse();
      expect(json.bms.bmd).toBe(true);

      const resolved = resolveChart(resolveBMSControlFlow(json, { random: () => 0 }));
      const plan = planBMDSynthesis(resolved)!;
      expect(plan.renders.some((render) => render.soundFont !== undefined)).toBe(false);
      const played = resolved.sampleTriggers.filter((trigger) => !plan.renderByEvent.has(trigger.event));
      expect(new Set(played.map((trigger) => trigger.samplePath))).toEqual(new Set(['ratchet.ogg', 'spring.ogg']));

      const definitions = plan.renders.map((render) => render.definition);
      expect(definitions.some((definition) => definition.drum)).toBe(true);
      expect(definitions.some((definition) => (definition.bank ?? 0) > 0)).toBe(true);
      expect(definitions.some((definition) => typeof definition.pan === 'number')).toBe(true);
      expect(definitions.some((definition) => Array.isArray(definition.pan))).toBe(true);
      expect(definitions.some((definition) => definition.pitchBend !== undefined)).toBe(true);
      expect(definitions.some((definition) => definition.expression !== undefined)).toBe(true);
      const controllers = new Set(definitions.flatMap((definition) => Object.keys(definition.controllers ?? {})));
      expect([...controllers].sort()).toEqual(['1', '11', '7', '91', '93']);
      // The vibrato curve is written for KaleidBeat; Be-Music leaves it out.
      expect(Object.values(json.resources.wav).some((value) => / M\d+=/.test(value))).toBe(true);
    });

    test('holds the note kinds and the two conditional blocks its text announces', async () => {
      const json = await parse();
      const resolved = resolveChart(resolveBMSControlFlow(json, { random: () => 0 }));

      const longNotes = resolved.notes.filter((note) => note.kind !== 'tap');
      // LN, CN, HCN and HLN in one chart, some of them with a sound on release.
      expect(new Set(longNotes.map((note) => note.lnMode))).toEqual(new Set([1, 2, 3, 4]));
      expect(resolved.mines.length).toBeGreaterThan(0);
      expect(resolved.potions.length).toBeGreaterThan(0);
      expect(resolved.dummyNotes.length).toBeGreaterThan(0);
      expect(resolved.invisibleNotes.length).toBeGreaterThan(0);

      const all = resolveBMSControlFlowWithDraws(json, [], { conditionalBranches: true });
      expect(all.prepared?.conditionalBlocks).toHaveLength(2);
      // Every branch brings notes of its own, and no text: Be-Music shows the `#DEFAULT` text whichever branch plays.
      expect(all.events.some((event) => event.channel === '99' && event.prepared?.conditional !== undefined)).toBe(
        false,
      );
      for (const [block, { branches }] of all.prepared!.conditionalBlocks!.entries()) {
        expect(branches).toHaveLength(4);
        for (const branch of branches.keys()) {
          const own = all.events.filter(
            (event) => event.prepared?.conditional?.block === block && event.prepared?.conditional.branch === branch,
          );
          expect(own.some((event) => isPlayableChannel(event.channel))).toBe(true);
        }
      }
    });
  });

  describe('coat-check/coat-check-*.bmd', () => {
    const parse = (mix = 'hyper') => parseChartFile(resolve(fixture('coat-check'), `coat-check-${mix}.bmd`));

    test('is one song in five difficulties, each harder than the one before', async () => {
      const charts = await Promise.all(['beginner', 'normal', 'hyper', 'another', 'insane'].map(parse));
      expect(charts.map((json) => json.metadata.difficulty)).toEqual([1, 2, 3, 4, 5]);
      expect(new Set(charts.map((json) => json.metadata.title))).toEqual(new Set(['Coat Check']));
      expect(new Set(charts.map((json) => json.metadata.subtitle)).size).toBe(5);

      const notes = charts.map((json) => resolveChart(resolveBMSControlFlow(json, { random: () => 0 })).notes);
      const levels = charts.map((json) => Number(json.metadata.playLevel));
      for (const harder of [1, 2, 3, 4]) {
        expect(levels[harder]).toBeGreaterThan(levels[harder - 1]!);
        expect(notes[harder]!.length).toBeGreaterThan(notes[harder - 1]!.length);
      }

      const mostAtOnce = notes.map((list) => {
        const chords = new Map<number, number>();
        for (const { beat } of list) chords.set(beat, (chords.get(beat) ?? 0) + 1);
        return Math.max(...chords.values());
      });
      expect(mostAtOnce.slice(0, 2)).toEqual([1, 2]);
      // BEGINNER stays on the eighths, which the swing leaves alone.
      expect(notes[0]!.every(({ beat }) => Number.isInteger(beat * 2))).toBe(true);
    });

    test('insane runs in sixteenths, but never asks one key for two of them in a row', async () => {
      const { notes } = resolveChart(resolveBMSControlFlow(await parse('insane'), { random: () => 0 }));
      const times = [...new Set(notes.map(({ seconds }) => seconds))].sort((a, b) => a - b);
      const sixteenths = times.filter((seconds, index) => index > 0 && seconds - times[index - 1]! < 0.15);
      expect(sixteenths.length).toBeGreaterThan(times.length / 2);

      for (const channel of new Set(notes.map((note) => note.channel))) {
        const lane = notes.filter((note) => note.channel === channel).sort((a, b) => a.seconds - b.seconds);
        const gaps = lane
          .slice(1)
          .map((note, index) => note.seconds - (lane[index]!.endSeconds ?? lane[index]!.seconds));
        // A sixteenth lasts 0.123 seconds at BPM 122.
        expect(Math.min(...gaps)).toBeGreaterThan(0.15);
      }
    });

    test('plays sound files and synthesizer definitions side by side', async () => {
      const resolved = resolveChart(resolveBMSControlFlow(await parse(), { random: () => 0 }));
      const plan = planBMDSynthesis(resolved)!;
      expect(plan.renders.some((render) => render.soundFont !== undefined)).toBe(false);

      const fromFile = resolved.sampleTriggers.filter((trigger) => !plan.renderByEvent.has(trigger.event));
      expect(fromFile.every((trigger) => trigger.samplePath?.endsWith('.ogg'))).toBe(true);
      // Both kinds sound on the keys as well as in the background.
      const keys = resolved.sampleTriggers.filter((trigger) => trigger.channel !== '01');
      expect(keys.some((trigger) => plan.renderByEvent.has(trigger.event))).toBe(true);
      expect(keys.some((trigger) => !plan.renderByEvent.has(trigger.event))).toBe(true);
      // The high strings all swell with a volume curve, and some lean into their note from a tone above.
      const strings = plan.renders.map((render) => render.definition).filter(({ program }) => program === 48);
      expect(strings.length).toBeGreaterThan(0);
      expect(strings.every(({ expression }) => expression?.length === 3)).toBe(true);
      expect(strings.some(({ pitchBend }) => pitchBend?.[0]?.[1] === 200 && pitchBend.at(-1)?.[1] === 0)).toBe(true);
    });

    test('swings: every second sixteenth of the hi-hats comes 2 ticks late', async () => {
      const resolved = resolveChart(resolveBMSControlFlow(await parse(), { random: () => 0 }));
      const hats = resolved.sampleTriggers.filter(
        (trigger) => trigger.samplePath === 'hat.ogg' && Math.floor(trigger.beat / 4) === 25,
      );
      // Ticks from the start of the bar, 48 to a beat.
      const ticks = [...new Set(hats.map((trigger) => Math.round((trigger.beat - 100) * 48)))].sort((a, b) => a - b);
      expect(ticks).toEqual([0, 14, 38, 48, 62, 86, 96, 110, 134, 144, 158, 182]);
    });

    test('cuts its bass line out of three long notes with #WAVCMD', async () => {
      const json = await parse();
      const modifiers = collectBmsWAVPlaybackModifiers(json);
      const roots: Record<string, number> = { 'bass_low.ogg': 32, 'bass_mid.ogg': 38, 'bass_high.ogg': 47 };
      const bass = Object.entries(json.resources.wav).filter(([, file]) => file in roots);
      const pitches = bass.map(([slot, file]) => roots[file]! + modifiers.get(slot)!.semitones!);
      const scale = [29, 30, 32, 34, 35, 36, 37, 38, 39, 40, 41, 43, 44, 46, 48, 49, 51];
      expect([...new Set(pitches)].sort((a, b) => a - b)).toEqual(scale);

      // A note lasts as long at every pitch: about 0.2 seconds when it is struck, 0.7 when it is held.
      const lengths = bass.map(([slot]) => modifiers.get(slot)!.durationSeconds!);
      expect(lengths.every((seconds) => Math.abs(seconds - 0.21) < 0.02 || Math.abs(seconds - 0.7) < 0.02)).toBe(true);
    });

    test('plays the chords and each repeat of the echo with #EXWAV', async () => {
      const json = await parse();
      const files = resolveBmsWAVResources(json);
      const modifiers = collectBmsWAVPlaybackModifiers(json);
      const volumes = collectBmsWAVVolumeMultipliers(json);
      const chords = Object.keys(files).filter((slot) => /^(?:stab_low|stab_high|ring)\.ogg$/.test(files[slot]!));
      // The file on E flat plays C and F too, and the ones on A flat play G flat and B flat.
      const frequencies = new Set(chords.map((slot) => modifiers.get(slot)?.frequencyHz ?? 44100));
      expect([...frequencies].sort((a, b) => a - b)).toEqual([37084, 39289, 44100, 49501]);

      // The first echo of the song: seven repeats, three sixteenths apart, that hop from side to side and fade.
      const resolved = resolveChart(resolveBMSControlFlow(json, { random: () => 0 }));
      const repeats = resolved.sampleTriggers
        .filter(({ sampleKey }) => files[sampleKey]?.startsWith('echo_') === true)
        .slice(0, 7);
      expect(repeats.map(({ beat }) => beat)).toEqual([0.75, 1.5, 2.25, 3, 3.75, 4.5, 5.25]);
      const sides = repeats.map(({ sampleKey }) => Math.sign(modifiers.get(sampleKey)!.pan!));
      expect(sides).toEqual([1, -1, 1, -1, 1, -1, 1]);
      const levels = repeats.map(({ sampleKey }) => volumes.get(sampleKey)!);
      expect(levels).toEqual([...levels].sort((a, b) => b - a));
    });

    const branched = ['hyper', 'another', 'insane'];
    test.each(branched)('%s sounds the same in every branch of its last chorus, with other keys', async (mix) => {
      const all = resolveBMSControlFlowWithDraws(await parse(mix), [], { conditionalBranches: true });
      expect(all.prepared?.conditionalBlocks).toHaveLength(1);
      const [block] = all.prepared!.conditionalBlocks!;
      expect(block!.measure).toBe(49);
      expect(block!.branches).toHaveLength(3);

      // `zz` and `zy` end long notes and make no sound.
      const branches = block!.branches.map((_, branch) =>
        all.events.filter(
          (event) => event.prepared?.conditional?.branch === branch && !['zz', 'zy'].includes(event.value),
        ),
      );
      const heard = branches.map((events) =>
        events.map((event) => `${eventToBeat(all, event).toFixed(4)} ${event.value}`).sort(),
      );
      expect(heard[0]).toEqual(heard[2]);
      expect(heard[1]).toEqual(heard[2]);

      // A long combo gets the densest branch, a low gauge the lightest, and #DEFAULT lies between them.
      const notes = branches.map((events) => events.filter((event) => isPlayableChannel(event.channel)).length);
      expect(notes[0]).toBeGreaterThan(notes[2]!);
      expect(notes[2]).toBeGreaterThan(notes[1]!);
    });
  });
});
