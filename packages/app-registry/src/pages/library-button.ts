import { html } from '@be-music/service-web-theme/server';
import type { Locale } from '@be-music/service-web-theme';
import type { LibraryReason } from '../library/contains.ts';
import { actionIcon } from './action-icon.ts';
import { browseText } from './browse-text.ts';

/** Where a subject is added to the library in Be-Music Play, and why the signed-in Account has it there already. */
export interface LibraryStatus {
  /** `https://play…/library/add?type=…&id=…` (section 3.5). */
  addURL: string;
  /** Why it is in the library (`libraryReasons`); empty when it is not, and always for a visitor. */
  reasons: readonly LibraryReason[];
}

/**
 * The "Add to library" button of a subject's page: it opens Be-Music Play's confirmation, which adds it so its new
 * releases arrive there. Once the subject is in the library, it says so and why ("In your library (Artist “…”)"), and
 * leads to the same page, where it can be removed. A `wide` button fills a narrow column, such as the one under an
 * avatar, so it puts the reasons on a line of their own instead of running out of the button.
 */
export function libraryButton(locale: Locale, status: LibraryStatus, options: { wide?: boolean } = {}) {
  const t = browseText(locale);
  const inLibrary = status.reasons.length > 0;
  const reasons = status.reasons
    .map((reason) => t.libraryReason(reason.kind, reason.name))
    .join(t.libraryReasonSeparator);
  const wide = options.wide === true;
  const label = !inLibrary
    ? t.addToLibrary
    : wide
      ? html`<span class="grid gap-0.5 text-left"
          ><span>${t.inLibrary('')}</span
          ><span class="text-muted-foreground text-xs font-normal" data-library-reasons>${reasons}</span></span
        >`
      : t.inLibrary(reasons);
  return html`<a
    class=${wide ? 'btn h-auto w-full justify-start py-2 whitespace-normal' : 'btn'}
    data-variant=${inLibrary ? 'secondary' : 'outline'}
    href=${status.addURL}
    data-library=${inLibrary ? 'in' : 'add'}
    data-tooltip=${t.libraryHint}
    data-side="bottom"
    >${actionIcon(inLibrary ? 'Check' : 'Plus')} ${label}</a
  >`;
}
