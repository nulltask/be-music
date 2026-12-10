// Writes src/basecoat.generated.css, the Basecoat components the page's chrome uses, which src/theme.css imports in
// place of all of Basecoat (scripts/css/basecoat-subset.ts). `prepare` runs it, and so does vite.config.ts before each
// dev server and build; on its own:
//   node scripts/build-basecoat.ts
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeBasecoatSubset, type BasecoatComponent } from '../../../scripts/css/basecoat-subset.ts';

const packageDir = resolve(import.meta.dirname, '..');

/**
 * The Basecoat components the page uses: app-play's own templates and the shared header, footer and sign-in panels. The
 * player's elements take theirs from `@be-music/player-ui` inside their shadow roots. A class whose component is missing
 * here renders unstyled.
 */
const BASECOAT_COMPONENTS: readonly BasecoatComponent[] = [
  'avatar',
  'badge',
  'button',
  'button-group',
  'card',
  'collapsible',
  'dialog',
  'field',
  'checkbox',
  'input',
  'kbd',
  'label',
  'native-select',
  'progress',
  'radio',
  'range',
  'switch',
  'tabs',
  'textarea',
  'tooltip',
];

/** Writes the page's Basecoat subset. */
export function buildBasecoat(): void {
  writeBasecoatSubset(packageDir, resolve(packageDir, 'src/basecoat.generated.css'), BASECOAT_COMPONENTS);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) buildBasecoat();
