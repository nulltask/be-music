import type { BeMusicJSON, BeMusicEvent } from '@be-music/chart-source';
import { detectFootPedal } from '@be-music/chart-model';

const timingChannels = new Set(['02', '03', '08', '09', 'SC']);

// Filter before drawing or computing reversal paths. The first close after an ignored
// nested opening ends the active block. Subsequent objects are unconditional.
export function kaleidBeatChart(source: BeMusicJSON): BeMusicJSON {
  let inside = false;
  const controlFlow = source.bms.controlFlow.filter((entry) => {
    if (entry.kind === 'directive') {
      switch (entry.command) {
        case 'CONDITIONAL':
          if (inside) return false;
          inside = true;
          break;
        case 'ENDCONDITIONAL':
          if (!inside) return false;
          inside = false;
          break;
        case 'WHEN':
        case 'ELSEWHEN':
        case 'DEFAULT':
          return inside;
        case 'RANDOM':
        case 'SETRANDOM':
        case 'IF':
        case 'ELSEIF':
        case 'ELSE':
        case 'ENDIF':
        case 'ENDRANDOM':
        case 'SWITCH':
        case 'SETSWITCH':
        case 'CASE':
        case 'SKIP':
        case 'DEF':
        case 'ENDSW':
          break;
      }
    }
    if (entry.kind === 'header' && ['4K', '6K', '8K'].includes(entry.command)) return false;
    return !(inside && entry.kind === 'object' && timingChannels.has(entry.channel));
  });
  const bms = { ...source.bms, controlFlow };
  delete bms.keyMode;
  const conditional = source.bmson.conditional;
  if (!conditional) return { ...source, bms };
  return {
    ...source,
    bms,
    events: source.events.filter((e) => !(e.bmson?.conditional && timingChannels.has(e.channel))),
    bmson: {
      ...source.bmson,
      conditional: { ...conditional, events: conditional.events.filter((e) => !timingChannels.has(e.channel)) },
    },
  };
}

function position(event: BeMusicEvent) {
  return [event.measure, event.channel, event.position[0] / event.position[1]].join('/');
}

// The resolved chart is a private copy. Keep a branch sound alongside a base
// note at the same position without changing ordinary same-lane replacement.
export function applyKaleidBeatLayout(chart: BeMusicJSON, path?: string) {
  if (chart.sourceFormat !== 'bms') return;
  // The 1.0.4 FHD skin shows a second scratch unless #PLAYER 3 enables the pedal.
  const channels = new Set(chart.events.map((e) => e.channel));
  if (chart.bms.player !== 3 && (channels.has('26') || channels.has('66')))
    chart.prepared = { ...chart.prepared, channel26Role: 'scratch' };
  if (
    !/\.pms$/i.test(path ?? '') &&
    ['11', '12', '13', '14', '15', '16', '17', '18', '19'].every((c) => channels.has(c)) &&
    !Array.from(channels).some((c) => c.startsWith('2')) &&
    detectFootPedal(chart, '7', path) !== '17'
  ) {
    // The native 7-key layout does not treat a full row as POPN-9.
    chart.events = chart.events.filter((e) => e.channel !== '17');
  }
  if (!chart.prepared?.conditionalBlocks) return;
  const base = new Set<string>(),
    branches = new Set<string>();
  for (const event of chart.events) {
    if (event.bmsLineOrder !== undefined && /^[12][1-9]$/.test(event.channel))
      (event.prepared?.conditional ? branches : base).add(position(event));
  }
  for (const event of chart.events) {
    if (event.bmsLineOrder !== undefined && (event.prepared?.conditional ? base : branches).has(position(event)))
      delete event.bmsLineOrder;
  }
}
