// The web fonts the built-in skins draw with, bundled from the `@fontsource/*` packages (`src/web-fonts.ts` imports their
// stylesheets). Every browser the player runs in reads WOFF2, so the build leaves the packages' WOFF fallbacks out, and
// keeps each WOFF2 file a file of its own, which a page fetches only when it draws a character of its `unicode-range`.

import type { Plugin } from 'vite-plus';

const FONTSOURCE_STYLESHEET = /\/node_modules\/@fontsource(?:-variable)?\/[^/]+\/[^?]+\.css(?:\?|$)/u;

/** Whether a module is a stylesheet of a `@fontsource` package. */
export function isFontsourceStylesheet(id: string): boolean {
  return FONTSOURCE_STYLESHEET.test(id.replaceAll('\\', '/'));
}

/** `css` without the WOFF source that follows a WOFF2 one in an `@font-face` rule's `src`. */
export function dropWoffFallbacks(css: string): string {
  return css.replace(/(format\((['"]?)woff2\2\))\s*,\s*url\([^)]*\)\s*format\((['"]?)woff\3\)/gu, '$1');
}

/** Whether a build output file is a web font: the service worker keeps these in a cache of their own. */
export function isWebFontFile(fileName: string): boolean {
  return fileName.endsWith('.woff2');
}

/** `build.assetsInlineLimit`: a font never goes into the stylesheet as a data URL; other assets keep Vite's rule. */
export function inlineAsset(filePath: string): boolean | undefined {
  return isWebFontFile(filePath) ? false : undefined;
}

/** Leaves the WOFF fallbacks of the `@fontsource` stylesheets out of the build. */
export function webFontsPlugin(): Plugin {
  return {
    name: 'be-music:web-fonts',
    enforce: 'pre',
    transform(code, id) {
      return isFontsourceStylesheet(id) ? { code: dropWoffFallbacks(code), map: null } : undefined;
    },
  };
}
