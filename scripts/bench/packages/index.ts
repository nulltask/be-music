import { playerUIBenchmarkPackage, playerUIReactBenchmarkPackage, playerUIVueBenchmarkPackage } from './player-ui.ts';
import { audioSampleBenchmarkPackage } from './audio-sample.ts';
import { audioSynthBenchmarkPackage } from './audio-synth.ts';
import { serviceAvatarBenchmarkPackage } from './service-avatar.ts';
import { registrySchemaBenchmarkPackage } from './registry-schema.ts';
import { nodeAudioBenchmarkPackage } from './player-node-audio.ts';
import {
  PACKAGE_NAMES,
  type BenchmarkPackageDefinition,
  type DefineBenchmarkCase,
  type PackageName,
} from '../exports.types.ts';
import { audioRendererBenchmarkPackage } from './audio-renderer.ts';
import { beatorajaSkinBenchmarkPackage } from './beatoraja-skin.ts';
import { chartBenchmarkPackage } from './chart.ts';
import { editorBenchmarkPackage } from './editor.ts';
import { jsonBenchmarkPackage } from './json.ts';
import { parserBenchmarkPackage } from './parser.ts';
import { lr2SkinBenchmarkPackage } from './lr2-skin.ts';
import { playerBenchmarkPackage } from './player.ts';
import { playerTUIBenchmarkPackage } from './player-tui.ts';
import { sceneModelBenchmarkPackage } from './scene-model.ts';
import { playerBrowserBenchmarkPackage } from './player-browser.ts';
import { skinSDKBenchmarkPackage } from './skin-sdk.ts';
import { stringifierBenchmarkPackage } from './stringifier.ts';
import { utilsBenchmarkPackage } from './utils.ts';

export const PACKAGE_DEFINITIONS: Record<PackageName, BenchmarkPackageDefinition> = {
  'shared-utils': utilsBenchmarkPackage,
  'chart-source': jsonBenchmarkPackage,
  'chart-model': chartBenchmarkPackage,
  'chart-parser': parserBenchmarkPackage,
  'chart-writer': stringifierBenchmarkPackage,
  'chart-editor': editorBenchmarkPackage,
  'audio-synth': audioSynthBenchmarkPackage,
  'audio-sample': audioSampleBenchmarkPackage,
  'service-avatar': serviceAvatarBenchmarkPackage,
  'registry-schema': registrySchemaBenchmarkPackage,
  'chart-audio-renderer': audioRendererBenchmarkPackage,
  'player-engine': playerBenchmarkPackage,
  'player-node-audio': nodeAudioBenchmarkPackage,
  'player-scene-model': sceneModelBenchmarkPackage,
  'player-terminal': playerTUIBenchmarkPackage,
  'skin-lr2': lr2SkinBenchmarkPackage,
  'skin-beatoraja': beatorajaSkinBenchmarkPackage,
  'player-skin-sdk': skinSDKBenchmarkPackage,
  'player-browser': playerBrowserBenchmarkPackage,
  'player-ui': playerUIBenchmarkPackage,
  'player-ui-react': playerUIReactBenchmarkPackage,
  'player-ui-vue': playerUIVueBenchmarkPackage,
};

export function registerAllExportsBenchmarkCases(define: DefineBenchmarkCase): void {
  for (const packageName of PACKAGE_NAMES) {
    PACKAGE_DEFINITIONS[packageName].registerCases(define);
  }
}
