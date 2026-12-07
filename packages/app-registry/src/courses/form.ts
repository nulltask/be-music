// The Course edit page's text fields (docs/registry-spec.md section 3.7): stages and trophies one per line, read into
// the draft the API takes and written back for the next edit.
import type { CourseDraftStage } from './definition.ts';

const MD5 = /^[0-9a-fA-F]{32}$/;
const SHA256 = /^[0-9a-fA-F]{64}$/;

/** Stages from lines of `<md5 and/or sha256> <title>`; a line without a hash is left out. */
export function parseStageLines(text: string): CourseDraftStage[] {
  const stages: CourseDraftStage[] = [];
  for (const line of text.split(/\r?\n/)) {
    const words = line.trim().split(/\s+/).filter(Boolean);
    const stage: CourseDraftStage = {};
    while (words.length > 0) {
      const word = words[0]!;
      if (MD5.test(word) && stage.md5 === undefined) stage.md5 = word.toLowerCase();
      else if (SHA256.test(word) && stage.sha256 === undefined) stage.sha256 = word.toLowerCase();
      else break;
      words.shift();
    }
    if (stage.md5 === undefined && stage.sha256 === undefined) continue;
    if (words.length > 0) stage.title = words.join(' ');
    stages.push(stage);
  }
  return stages;
}

/** The stage lines {@link parseStageLines} reads back. */
export const stageLines = (stages: readonly CourseDraftStage[]) =>
  stages
    .map((stage) => [stage.md5, stage.sha256, stage.title].filter((part) => part !== undefined).join(' '))
    .join('\n');

/** Trophies from lines of `<name> <miss rate> <score rate>`; a line without both rates is left out. */
export function parseTrophyLines(text: string): { name: string; missRate: number; scoreRate: number }[] {
  const trophies = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^(.+?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/.exec(line.trim());
    if (match !== null) trophies.push({ name: match[1]!, missRate: Number(match[2]), scoreRate: Number(match[3]) });
  }
  return trophies;
}

export const trophyLines = (trophies: readonly { name: string; missRate: number; scoreRate: number }[]) =>
  trophies.map((trophy) => `${trophy.name} ${trophy.missRate} ${trophy.scoreRate}`).join('\n');
