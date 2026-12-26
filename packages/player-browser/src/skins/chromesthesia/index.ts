import {
  BE_MUSIC_SKIN_API_VERSION,
  cabinetStage,
  narrowCabinetStage,
  tallStage,
  type BeMusicSkin,
} from '@be-music/player-skin-sdk';
import { definePixiSkin } from '../pixi-kit/index.ts';
import { chromesthesiaDecideSkin } from './decide.ts';
import { renderChromesthesiaChrome } from './gameplay-chrome.ts';
import { BOMB_DURATION_MS, JUDGMENT_PARTICLES_SETTING, renderChromesthesiaBombs } from './hits.ts';
import { COMBO_MILESTONE_SETTING } from './moments.ts';
import {
  renderChromesthesiaLanes,
  renderChromesthesiaLongNote,
  renderChromesthesiaMine,
  renderChromesthesiaNote,
} from './playfield.ts';
import { chromesthesiaResultSkin } from './result.ts';
import { chromesthesiaSelectSkin } from './select.ts';
import { AQUA, AZURE, CORAL, GOLD, ROSE, VOID } from './style.ts';

/**
 * Chromesthesia — the spiritual successor to Synesthesia: a flight through open space. Its stars, its streams of light
 * and the body at its heart answer every sound, and every touch stirs them.
 */
export const chromesthesiaSkin: BeMusicSkin = definePixiSkin({
  apiVersion: BE_MUSIC_SKIN_API_VERSION,
  id: 'chromesthesia',
  label: 'Chromesthesia',
  version: '1.0.0',
  author: { name: 'Be-Music', url: 'https://github.com/nulltask/be-music' },
  description:
    'A flight through open space, where every sound has its colour and every hit, press and pointer move stirs the light.',
  homepage: 'https://github.com/nulltask/be-music',
  license: 'MIT',
  fontLoads: ['400 16px "Orbitron"', '500 16px "Orbitron"', '300 12px "M PLUS 1p"', '500 12px "M PLUS 1p"'],
  stage: cabinetStage,
  narrowStage: narrowCabinetStage,
  portraitStage: tallStage,
  settings: [JUDGMENT_PARTICLES_SETTING, COMBO_MILESTONE_SETTING],
  gameplay: {
    renderChrome: renderChromesthesiaChrome,
    renderLanes: renderChromesthesiaLanes,
    renderNote: renderChromesthesiaNote,
    renderMine: renderChromesthesiaMine,
    renderLongNote: renderChromesthesiaLongNote,
    renderBombs: renderChromesthesiaBombs,
    bombDurationMs: BOMB_DURATION_MS,
    guideLabel: {
      fontFamily: 'Orbitron',
      fontWeight: '500',
      fontSize: 11,
      colors: { bpm: GOLD, stop: CORAL, scroll: AZURE, speed: ROSE },
    },
    // The same dark as the wells, with a thread of light along the edge the notes come from.
    laneCover: { color: VOID, stripeColor: AZURE, stripeAlpha: 0.05, edgeColor: AQUA, edgeAlpha: 0.6 },
  },
  select: chromesthesiaSelectSkin,
  decide: chromesthesiaDecideSkin,
  result: chromesthesiaResultSkin,
});
