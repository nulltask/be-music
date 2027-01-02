// Draws the picture link previews of the player show (`packages/worker-play/src/link-preview.ts`). The PNG is kept in
// git, so a build needs no renderer; after changing the drawing, run:
//   pnpm --filter @be-music/app-play run build:link-preview
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { drawLinkCard } from '@be-music/service-link-preview/node';

const output = join(resolve(import.meta.dirname, '..'), 'public/link-preview.png');
const png = await drawLinkCard({
  service: 'Play',
  kind: 'BMS player',
  title: 'Play BMS in your browser',
  subtitle: 'Your own charts, and those of Be-Music Registry',
});
writeFileSync(output, png);
console.log(`wrote public/link-preview.png (${png.length} B)`);
