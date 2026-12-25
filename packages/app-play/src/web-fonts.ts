// The faces the built-in skins list in `fontLoads`, served from the player's own origin. Importing their stylesheets puts
// the `@font-face` rules into the page's stylesheet, so they are there before the first script runs and
// `document.fonts.load` finds them (`services/built-in-skins.ts`); a rule still in flight matches nothing, and the wait for
// the fonts ends at once. Each stylesheet lists one weight in slices the browser fetches as characters need them.
import '@fontsource/m-plus-1p/300.css';
import '@fontsource/m-plus-1p/500.css';
import '@fontsource/orbitron/400.css';
import '@fontsource/orbitron/500.css';
