import { defineConfig } from 'vite-plus';
import { createPackageConfig } from '../../vite.package.config.ts';

export default defineConfig({
  pack: createPackageConfig({
    packageDir: import.meta.dirname,
    entries: {
      index: 'src/index.ts',
      // Node only: compresses a SoundFont's samples with FFmpeg processes.
      ffmpeg: 'src/ffmpeg.ts',
    },
  }),
});
