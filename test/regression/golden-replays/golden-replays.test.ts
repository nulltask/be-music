import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLAY_MODE_LAYOUTS } from '@be-music/chart-model';
import { NONSTOP_STITCH_VERSION, resolveNonstopRun } from '@be-music/player-engine/course';
import {
  COURSE_REPLAY_FILE_SUFFIX,
  createReplayRules,
  parseCourseReplay,
  parseReplay,
  rejudgeCourseReplay,
  rejudgeReplay,
  REPLAY_FILE_SUFFIX,
  resolveRulesetConfig,
  serializeCourseReplay,
  serializeReplay,
  simulateReplay,
  type BeMusicReplay,
  type ResolveRulesetOptions,
} from '@be-music/player-engine/replay';
import { resolveGaugeTypes, RULESET_IDS, type RulesetId } from '@be-music/player-engine/ruleset';
import { describe, expect, test } from 'vite-plus/test';
import {
  GOLDEN_COURSES,
  GOLDEN_PLAYS,
  goldenCourseOptions,
  recordGoldenCourse,
  recordGoldenPlay,
  stitchGoldenCourse,
} from './plays.ts';

/**
 * Golden replays: stored replays, and in `__expected__/<ruleset>-<revision>.json` what each ruleset makes of them and
 * the windows, gauges and rules it judges by. The corpus next to this suite pins judging as well, but its files name no
 * version and are recorded again with any other change. These hold the results to the versions they were made under
 * (docs/versioning.md): judging that changes under the same version fails with what to do about it.
 */

const directory = dirname(fileURLToPath(import.meta.url));
const RECORD_EXPECTED = 'pnpm test:regression golden-replays -u';
const RECORD_REPLAYS = `BE_MUSIC_RECORD_GOLDEN_REPLAYS=1 ${RECORD_EXPECTED}`;
const playFile = (name: string): string => resolve(directory, `replays/${name}${REPLAY_FILE_SUFFIX}`);
const courseFile = (name: string): string => resolve(directory, `replays/${name}${COURSE_REPLAY_FILE_SUFFIX}`);

if (process.env.BE_MUSIC_RECORD_GOLDEN_REPLAYS === '1') {
  await mkdir(resolve(directory, 'replays'), { recursive: true });
  for (const [name, build] of Object.entries(GOLDEN_PLAYS))
    await writeFile(playFile(name), `${serializeReplay(await recordGoldenPlay(build()))}\n`);
  for (const [name, placement] of Object.entries(GOLDEN_COURSES))
    await writeFile(courseFile(name), `${serializeCourseReplay(await recordGoldenCourse(placement))}\n`);
}

/** Reads a stored replay, which a build of other versions refuses. */
async function readStored<T>(file: string, parse: (text: string) => T): Promise<T> {
  const text = await readFile(file, 'utf8');
  try {
    return parse(text);
  } catch (error) {
    throw new Error(
      `${file} is not read any more. A replay of stable versions has to be. While they are 0, record the replays again with \`${RECORD_REPLAYS}\`.`,
      { cause: error },
    );
  }
}

const readPlay = (name: string): Promise<BeMusicReplay> => readStored(playFile(name), parseReplay);
const readCourse = (name: string) => readStored(courseFile(name), parseCourseReplay);

/** What to do about judging that changed under `version`, by whether the version is still `0`. */
function changedUnder(version: string, isStable: boolean, record: string, raise: string): string {
  const steps = isStable
    ? `${version} is stable, so stored data relies on it: ${raise}`
    : `${version} is a development version, which may change: record the files again with \`${record}\` and review the difference.`;
  return `The golden replays differ under ${version}. If you did not mean to change the rules, this is a regression. Otherwise: ${steps} See docs/versioning.md, sections 3 and 8.`;
}

/** An object on one line. */
const line = (value: object): string => JSON.stringify(value).replaceAll('"', '');

const RANKS = [0, 1, 2, 3];
const LANE_MODES = ['5 KEY SP', '7 KEY SP', '9 KEY (PMS-STD)', '24 KEY SP'];
const COURSE_KINDS = ['grade', 'expert', 'nonstop'] as const;

/** The rules `ruleset` judges `replay` by: its windows by `#RANK` and lane mode, each gauge it offers, and the rest. */
function describeRules(replay: BeMusicReplay, ruleset: RulesetId) {
  const configOf = (chart: Partial<BeMusicReplay['chart']>, options?: ResolveRulesetOptions) =>
    resolveRulesetConfig({ ...replay, chart: { ...replay.chart, ...chart } }, ruleset, options);
  const windowsOf = (chart: Partial<BeMusicReplay['chart']>) =>
    Object.fromEntries(Object.entries(configOf(chart).windows).map(([name, set]) => [name, line(set)]));
  const gaugesOf = (chart: Partial<BeMusicReplay['chart']>, course?: ResolveRulesetOptions['course']) =>
    Object.fromEntries(
      resolveGaugeTypes(ruleset).map((selectedGauge) => [
        selectedGauge,
        line(configOf(chart, { selectedGauge, course }).gauge),
      ]),
    );
  const {
    windows: _windows,
    gauge: _gauge,
    id: _id,
    rulesetId: _rulesetId,
    // What the screen shows, which no result depends on: a version does not cover it.
    poorBGAOnlyWithoutCombo: _poorBGAOnlyWithoutCombo,
    ...rest
  } = configOf({});
  return {
    ...rest,
    windows: {
      ...Object.fromEntries(
        RANKS.map((value) => [`#RANK ${value}`, windowsOf({ judgeRank: { rank: { value, unit: 'index' } } })]),
      ),
      ...Object.fromEntries(LANE_MODES.map((laneMode) => [laneMode, windowsOf({ laneMode })])),
    },
    gauges: {
      ...Object.fromEntries(LANE_MODES.map((laneMode) => [laneMode, gaugesOf({ laneMode })])),
      ...Object.fromEntries(COURSE_KINDS.map((kind) => [`${kind} course`, gaugesOf({}, { kind })])),
    },
  };
}

describe('golden replays', () => {
  test('the lane modes are ones a replay records', () => {
    const labels = Object.values(PLAY_MODE_LAYOUTS).map((layout) => layout.label);
    expect(labels).toEqual(expect.arrayContaining(LANE_MODES));
  });

  test.each(RULESET_IDS)('%s judges the stored replays as its version did', async (ruleset) => {
    const plays: Record<string, unknown> = {};
    for (const name of Object.keys(GOLDEN_PLAYS)) {
      const replay = await readPlay(name);
      plays[name] = {
        ...rejudgeReplay(replay, { ruleset }),
        gauges: Object.fromEntries(
          resolveGaugeTypes(ruleset).map((selectedGauge) => [
            selectedGauge,
            line(simulateReplay(replay, { ruleset, selectedGauge }).gauge),
          ]),
        ),
      };
    }
    const courses: Record<string, unknown> = {};
    for (const name of Object.keys(GOLDEN_COURSES))
      courses[name] = rejudgeCourseReplay(await readCourse(name), { ruleset });
    const normalPlay = await readPlay('normal-play');
    const { id } = resolveRulesetConfig(normalPlay, ruleset);
    const { versions, longNotes } = createReplayRules(ruleset);
    const actual = {
      versions: { ruleset: id, 'play.rules.versions': versions[ruleset], 'play.rules.longNotes': longNotes },
      rules: describeRules(normalPlay, ruleset),
      plays,
      courses,
    };

    const file = resolve(directory, `__expected__/${id.replace('/', '-')}.json`);
    const text = `${JSON.stringify(actual, null, 2)}\n`;
    if (!existsSync(file)) {
      const message = `There is no golden file of ${id}. Record it with \`${RECORD_EXPECTED}\`, and keep the file of the version before if that one was stable.`;
      await expectSnapshot(text, file, message);
      return;
    }
    const isStable = !id.endsWith('/0');
    const message = changedUnder(
      id,
      isStable,
      RECORD_EXPECTED,
      'raise the revision in the ruleset’s config (or `play.rules.longNotes`, where only long notes changed) and keep this file.',
    );
    // The file of a stable version is never written again, `-u` or not.
    if (isStable) expect(text, message).toBe(await readFile(file, 'utf8'));
    else await expectSnapshot(text, file, message);
  });

  test.each(Object.entries(GOLDEN_COURSES))('%s is stitched as its version did', async (name, placement) => {
    const stored = (await readCourse(name)).nonstop!;
    const course = stitchGoldenCourse(placement);
    const options = goldenCourseOptions(course);
    const { chart } = await recordGoldenPlay({ chart: course.chart, presses: [], options });
    const { replay, ...run } = resolveNonstopRun(course, stored.replay);
    expect(
      { ...run, chart },
      changedUnder(
        `NONSTOP stitching ${NONSTOP_STITCH_VERSION}`,
        NONSTOP_STITCH_VERSION !== 0,
        RECORD_REPLAYS,
        'raise NONSTOP_STITCH_VERSION, keep the old rules for the replays that name them, and keep this file.',
      ),
    ).toEqual({ ...stored, replay: undefined, chart: replay.chart });
  });
});

/** `toMatchFileSnapshot`, whose error does not carry the assertion's message. */
async function expectSnapshot(text: string, file: string, message: string): Promise<void> {
  try {
    await expect(text).toMatchFileSnapshot(file);
  } catch (error) {
    if (error instanceof Error) error.message = `${message}\n\n${error.message}`;
    throw error;
  }
}
