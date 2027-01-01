import * as api from '@be-music/service-avatar';
import type { BenchmarkPackageDefinition } from '../exports.types.ts';

export const serviceAvatarBenchmarkPackage: BenchmarkPackageDefinition = {
  module: api,
  registerCases(define) {
    const bytes = Uint8Array.of(0xff, 0xd8, 0xff);
    define('service-avatar.detectAvatarType', {
      run: () => {
        api.detectAvatarType(bytes);
      },
    });
    define('service-avatar.generatedAvatarSVG', {
      // 2: draws a turntable instead of a 5 by 5 grid. 3: draws a flag.
      revision: 3,
      run: () => {
        api.generatedAvatarSVG('user');
      },
    });
    define('service-avatar.generatedTeamAvatarSVG', {
      run: () => {
        api.generatedTeamAvatarSVG('team');
      },
    });
    const random = Uint32Array.of(19, 1, 427);
    define('service-avatar.generateHandle', {
      run: () => {
        api.generateHandle(random);
      },
    });
    define('service-avatar.normalizeDisplayName', {
      run: () => {
        api.normalizeDisplayName('  ビートを刻むたろう 🎹 ');
      },
    });
    define('service-avatar.normalizeHandle', {
      run: () => {
        api.normalizeHandle('  DJ_Taro ');
      },
    });
    define('service-avatar.prepareAvatarUpload', {
      run: async () => {
        await api.prepareAvatarUpload('user', bytes);
      },
    });
  },
};
