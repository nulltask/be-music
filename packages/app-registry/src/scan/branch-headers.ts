import { applyBMSHeader } from '@be-music/chart-parser/core';
import { createEmptyJSON, type BeMusicJSON, type BMSControlFlowHeaderEntry } from '@be-music/chart-source';

/** The headers that name a sound, an image or a video. */
const ASSET_HEADER = /^(?:(?:EX)?WAV[0-9A-Z]{2}|BMP[0-9A-Z]{2}|STAGEFILE|BACKBMP|BANNER|VIDEOFILE|MOVIE)$/u;

/**
 * The header lines of a chart's `#RANDOM` and `#SWITCH` branches that some play can apply. A line that a later one
 * outside the branches redefines never takes effect. Of a `#CONDITIONAL` block, a play applies the headers of the first
 * `#DEFAULT` branch alone (`evaluateControlFlow` in `@be-music/chart-model`).
 */
function applicableBranchHeaders(chart: BeMusicJSON): BMSControlFlowHeaderEntry[] {
  const headers: BMSControlFlowHeaderEntry[] = [];
  const conditionals: { active: boolean; matched: boolean }[] = [];
  for (const entry of chart.bms.controlFlow) {
    if (entry.kind === 'header') {
      if (entry.overriddenByLaterHeader !== true && conditionals.every(({ active }) => active)) headers.push(entry);
      continue;
    }
    if (entry.kind !== 'directive') continue;
    const block = conditionals.at(-1);
    if (entry.command === 'CONDITIONAL') conditionals.push({ active: false, matched: false });
    else if (entry.command === 'ENDCONDITIONAL') conditionals.pop();
    else if (block !== undefined && (entry.command === 'WHEN' || entry.command === 'ELSEWHEN')) block.active = false;
    else if (block !== undefined && entry.command === 'DEFAULT') {
      block.active = !block.matched;
      block.matched = true;
    }
  }
  return headers;
}

/**
 * A chart for each header line in the control flow of `chart` that names a sound, an image or a video, holding that line
 * alone. Branches may give one slot different files, so together with `chart` itself they hold every file that some draw
 * uses, each readable with the functions that read a whole chart.
 */
export function branchAssetCharts(chart: BeMusicJSON): BeMusicJSON[] {
  return applicableBranchHeaders(chart)
    .filter(({ command }) => ASSET_HEADER.test(command))
    .map(({ command, commandRaw, value }) => {
      const branch = createEmptyJSON(chart.sourceFormat);
      if (chart.idBase !== undefined) branch.idBase = chart.idBase;
      applyBMSHeader(branch, commandRaw ?? command, value);
      return branch;
    });
}
