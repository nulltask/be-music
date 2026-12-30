/**
 * What the beatoraja select view's skin reads of a chart bar beyond its library entry (`BeatorajaSelectView`): the
 * chart's key mode, traits, note kinds, densities, length, BPM range and main BPM, worked out once per chart and kept in
 * weak maps keyed by the library entry. What it reads off the notes and events is the chart as a list shows it before any
 * `#RANDOM` draw (`resolveListedChart`).
 */

import { resolveChartLongNoteMode, resolveChartTotal } from '@be-music/chart-model';
import type { ChartPlayVariant } from '@be-music/chart-model';
import type { BeatorajaChartTraits, BeatorajaChartFacts } from '@be-music/skin-beatoraja/scene';
import {
  resolveLibraryChartDifficultyValue,
  resolveLibraryChartPlayVariant,
  resolveListedChart,
  type LibraryChart,
} from '@be-music/player-scene-model';
import {
  beatorajaLastTimeMs,
  computeBeatorajaChartDensity,
  type ChartDensity,
} from '../../../chart/beatoraja/density.ts';
import { extractChartSubartist } from '../../../chart/beatoraja/meta.ts';
import { computeBeatorajaNoteBreakdown, type NoteBreakdown } from '../../../chart/beatoraja/note-counts.ts';
import { beatorajaChartTraits } from '../../../chart/beatoraja/play-facts.ts';
import { readResolvedBPMRange } from '../../../chart/bpm-range.ts';
import { resolveShownChart, resolveShownChartMainBPM } from '../../../chart/main-bpm.ts';

/**
 * `resolveLibraryChartPlayVariant` walks the chart's events / metadata to classify keys mode. On a
 * malformed entry it can throw; a per-frame op-set computation must never throw, so we wrap
 * with a try/catch and fall back to `undefined` (= no `KEYSONG_*` op set, "modeless" bar).
 */
export function safeResolveChartVariant(chartEntry: LibraryChart): ChartPlayVariant | undefined {
  try {
    return resolveLibraryChartPlayVariant(chartEntry);
  } catch {
    return undefined;
  }
}

/**
 * What the skin reads of a chart bar beyond its library entry (`BeatorajaChartFacts`), kept per chart until
 * its entry takes another parsed chart, as a Registry chart's does once its file is read. The facts
 * that walk the chart (traits, note kinds, densities, length, BPM range, main BPM) are read the first time a skin asks
 * for them.
 */
export function selectChartFacts(chartEntry: LibraryChart): BeatorajaChartFacts {
  const kept = SELECT_CHART_FACTS.get(chartEntry);
  let facts = kept?.chart === chartEntry.chart ? kept.facts : undefined;
  if (facts === undefined) {
    const listed = resolveListedChart(chartEntry.chart);
    const { value: total } = resolveChartTotal(listed);
    // `#DEFEXRANK` replaces `#RANK`, as beatoraja's `BMSModel` keeps one judge rank.
    const { defExRank } = listed.bms;
    const rank = defExRank !== undefined && defExRank > 0 ? defExRank : listed.metadata.rank?.value;
    const declared = Number(listed.bms.displayBPM);
    const displayBPM = Number.isFinite(declared) && declared > 0 ? declared : undefined;
    const difficulty = resolveLibraryChartDifficultyValue(chartEntry);
    const playVariant = safeResolveChartVariant(chartEntry);
    const measure = memo(() => measureChart(chartEntry));
    facts = {
      ...(playVariant !== undefined ? { playVariant } : {}),
      get traits(): BeatorajaChartTraits {
        return measure().traits;
      },
      ...(difficulty !== undefined ? { difficulty } : {}),
      ...(rank !== undefined ? { judgeRank: rank } : {}),
      ...(total !== undefined ? { total } : {}),
      lnMode: resolveChartLongNoteMode(listed),
      get subartist(): string {
        return extractChartSubartist(chartEntry.chart);
      },
      get noteBreakdown(): NoteBreakdown {
        return measure().noteBreakdown;
      },
      get density(): ChartDensity {
        return measure().density;
      },
      get lengthSeconds(): number {
        return measure().lengthSeconds;
      },
      get bpmRange(): { min: number; max: number } | undefined {
        return displayBPM === undefined ? measure().bpmRange : { min: displayBPM, max: displayBPM };
      },
      get mainBPM(): number | undefined {
        return displayBPM ?? resolveShownChartMainBPM(chartEntry.chart, chartEntry.chartPath);
      },
    };
    SELECT_CHART_FACTS.set(chartEntry, { chart: chartEntry.chart, facts });
  }
  return facts;
}
const SELECT_CHART_FACTS = new WeakMap<LibraryChart, { chart: LibraryChart['chart']; facts: BeatorajaChartFacts }>();

/** What is read off a chart's notes and events. */
type ChartMeasures = Pick<BeatorajaChartFacts, 'bpmRange'> &
  Required<Pick<BeatorajaChartFacts, 'traits' | 'noteBreakdown' | 'density' | 'lengthSeconds'>>;

/** Reads a chart's notes and events, all of one resolved chart (`resolveShownChart`). One that does not resolve is empty. */
function measureChart({ chart, chartPath }: LibraryChart): ChartMeasures {
  const random = chart.bms.controlFlow.some(
    (entry) => entry.kind === 'directive' && (entry.command === 'RANDOM' || entry.command === 'SETRANDOM'),
  );
  const resolved = resolveShownChart(chart, chartPath);
  if (resolved === undefined) return { ...NOTHING_MEASURED, traits: { random } };
  // beatoraja's song database keeps whole BPMs (`SongData.minbpm` / `maxbpm`), and a chart's length to its last object.
  const { min, max } = readResolvedBPMRange(resolved);
  return {
    traits: { ...beatorajaChartTraits(resolved), random },
    noteBreakdown: computeBeatorajaNoteBreakdown(resolved),
    density: computeBeatorajaChartDensity(resolved),
    lengthSeconds: Math.max(0, beatorajaLastTimeMs(resolved) ?? 0) / 1000,
    ...(max > 0 ? { bpmRange: { min: Math.trunc(min), max: Math.trunc(max) } } : {}),
  };
}

const NO_DENSITY = { whole: 0, afterDot: 0 };
const NOTHING_MEASURED: Omit<ChartMeasures, 'traits'> = {
  noteBreakdown: { normal: 0, ln: 0, scratch: 0, bss: 0 },
  density: { peak: NO_DENSITY, end: NO_DENSITY, average: NO_DENSITY },
  lengthSeconds: 0,
};

/** `read`, called once at most. */
function memo<T>(read: () => T): () => T {
  let kept: { readonly value: T } | undefined;
  return () => (kept ??= { value: read() }).value;
}
