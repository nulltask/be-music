import {
  BE_MUSIC_SKIN_API_VERSION,
  cabinetStage,
  narrowCabinetStage,
  tallStage,
  type BeMusicSkin,
} from '@be-music/player-skin-sdk';
import { definePixiSkin } from '../../pixi-kit/index.ts';
import { JUDGMENT_PARTICLES_SETTING } from '../burst-budget.ts';
import { FROSTED_GLASS_SETTING } from '../glass.ts';
import { COMBO_MILESTONE_SETTING } from '../moments.ts';
import { haloDecideSkin } from './decide.ts';
import { haloGameplay } from './gameplay.ts';
import { COLOR_SCHEME_SETTING } from './palette.ts';
import { haloResultSkin } from './result.ts';
import { haloSelectSkin } from './select.ts';

export const haloSkin: BeMusicSkin = definePixiSkin({
  apiVersion: BE_MUSIC_SKIN_API_VERSION,
  id: 'halo',
  label: 'Halo',
  version: '1.0.0',
  author: { name: 'Be-Music', url: 'https://github.com/nulltask/be-music' },
  description: 'A customizable ring of particles that follows the music from chart select to the final grade.',
  homepage: 'https://github.com/nulltask/be-music',
  license: 'MIT',
  fontLoads: ['400 16px "Orbitron"', '500 16px "Orbitron"', '300 12px "M PLUS 1p"', '500 12px "M PLUS 1p"'],
  stage: cabinetStage,
  narrowStage: narrowCabinetStage,
  portraitStage: tallStage,
  settings: [COLOR_SCHEME_SETTING, FROSTED_GLASS_SETTING, JUDGMENT_PARTICLES_SETTING, COMBO_MILESTONE_SETTING],
  gameplay: haloGameplay,
  select: haloSelectSkin,
  decide: haloDecideSkin,
  result: haloResultSkin,
});
