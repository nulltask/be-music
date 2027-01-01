/**
 * In-place updates of an author page with htmx (client/in-place.ts bundles it). A form that acts on the page, and the
 * poll of a page that waits for a job, fetch the page as usual and morph its body (`<main id="main">`) into the page
 * in view. Unchanged elements stay, so the Be-Music Play preview keeps playing, the scroll position and focus stay,
 * and an open dialog stays open. The forms keep their `method` and `action`: without the script they post the plain
 * way, and the page reloads itself while a job runs (`<noscript>`).
 */

/** What an in-place update replaces, and what it takes from the page the server answers with. */
export const IN_PLACE_TARGET = '#main';
/** Morphing keeps the elements that did not change, the preview's frame among them. */
export const IN_PLACE_SWAP = 'outerMorph';
/**
 * The breadcrumb trail, which names the page above its body. It follows each update, so a track whose title the scan
 * just read is called the same there as in the body.
 */
export const BREADCRUMBS_ID = 'breadcrumbs';
/** Marks the element that polls the page while a job runs (written out as `data-poll` in the draft page). */
export const POLL_ATTRIBUTE = 'data-poll';
