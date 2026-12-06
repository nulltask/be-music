import * as playerBrowserAPI from '@be-music/player-browser';
import { registerPlayerBrowserExportsCases } from '../../../packages/player-browser/scripts/exports-cases.ts';
import type { BenchmarkPackageDefinition } from '../exports.types.ts';

export const playerBrowserBenchmarkPackage: BenchmarkPackageDefinition = {
  module: playerBrowserAPI as Record<string, unknown>,
  registerCases: registerPlayerBrowserExportsCases,
};
