import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sineWAV, writeChecklistFixtures } from '../../../scripts/course-checklist/fixtures.ts';

/**
 * Writes the checklist fixtures (charts, course files and the minimal fixture skins) to a temp dir the specs serve
 * their drops from (`E2E_FIXTURES`), and removes it once the run is over.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  const dir = await mkdtemp(join(tmpdir(), 'be-music-e2e-'));
  await writeChecklistFixtures(dir);
  const branch = join(dir, 'branch');
  await mkdir(branch);
  await writeFile(join(branch, 'tick.wav'), sineWAV(660, 0.137, 9000, true));
  await writeFile(join(branch, 'other.wav'), sineWAV(880, 0.173, 9000, true));
  await writeFile(
    join(branch, 'clock.bms'),
    [
      '#TITLE Branch clock',
      '#BPM 240',
      '#WAV01 tick.wav',
      '#WAV02 other.wav',
      '#00101:01',
      ...[2, 3, 4].flatMap((bar) => [
        '#CONDITIONAL ' + bar,
        '#WHEN AUTO==1',
        '#00' + bar + '01:01',
        '#DEFAULT',
        '#00' + bar + '01:02',
        '#ENDCONDITIONAL',
      ]),
      '#00511:01',
    ].join('\n'),
  );
  const pedal = join(dir, 'pedal-skin');
  await cp(join(dir, 'skins/lr2'), pedal, { recursive: true });
  await writeFile(
    join(pedal, 'LR2files/Theme/E2E/Play/play_fp.lr2skin'),
    [
      '#INFORMATION,19,Pedal test,Be-Music,',
      '#ENDOFHEADER',
      '#STARTINPUT,0',
      '#LOADSTART,0',
      '#LOADEND,0',
      '#PLAYSTART,300',
      '#IMAGE,LR2files\\Theme\\E2E\\parts.png',
      '#SRC_IMAGE,0,0,0,0,64,64,1,1,0,0',
      '#DST_IMAGE,0,0,0,0,640,480,0,255,255,255,255,0,0,0,0,0,0,0,0,0',
      '#SRC_NOTE,8,0,0,128,64,8,1,1,0,0',
      '#SRC_NOTE,9,0,0,192,64,8,1,1,0,0',
      '#DST_NOTE,8,0,120,400,60,8,0,255,255,255,255,0,0,0,0,0,0,0,0,0',
      '#DST_NOTE,9,0,460,400,60,8,0,255,255,255,255,0,0,0,0,0,0,0,0,0',
    ].join('\n'),
  );
  process.env.E2E_FIXTURES = dir;
  return () => rm(dir, { recursive: true, force: true });
}
