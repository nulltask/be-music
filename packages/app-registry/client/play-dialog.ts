/** What a click on a play link (`a[data-play]`) asks of the play dialog. */
export interface PlayRequest {
  /** The release's manifest URL, from the link's `?release=`. */
  manifestURL: string;
  /** The track's name, shown under the heading. */
  title: string;
  /** Whether the track is in the Account's library already, so there is nothing to add. */
  following: boolean;
}

type Click = Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>;

/** Whether a click follows a link in this tab: not another button, nor one a modifier key sends elsewhere. */
export const followsInPlace = (click: Click) =>
  click.button === 0 && !click.metaKey && !click.ctrlKey && !click.shiftKey && !click.altKey;

/** The play request of a play link, or `undefined` when its URL names no release. */
export function playRequestOf(link: {
  href: string;
  title?: string | undefined;
  following: boolean;
}): PlayRequest | undefined {
  if (!URL.canParse(link.href)) return undefined;
  const manifestURL = new URL(link.href).searchParams.get('release');
  if (manifestURL === null || manifestURL === '') return undefined;
  return { manifestURL, title: link.title ?? '', following: link.following };
}

/**
 * Opens the play dialog (src/pages/play-dialog.ts) from a play link, when the page has one: a signed-in Account's.
 * Without it the link plays the release directly, as a test play. The listener sits on the root, so links an in-place
 * update brings in open it too.
 */
export function mountPlayDialog(root: Document): void {
  root.addEventListener('click', (event) => {
    const dialog = root.querySelector<HTMLDialogElement>('dialog[data-play-dialog]');
    if (dialog === null) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[data-play]') : null;
    if (link === null || !followsInPlace(event)) return;
    const request = playRequestOf({
      href: link.href,
      title: link.dataset['play'],
      following: link.hasAttribute('data-play-following'),
    });
    if (request === undefined) return;
    event.preventDefault();
    dialog.querySelector<HTMLInputElement>('input[name=release]')!.value = request.manifestURL;
    const add = dialog.querySelector<HTMLInputElement>('input[name=add]')!;
    add.checked = false;
    add.disabled = request.following;
    for (const element of dialog.querySelectorAll<HTMLElement>('[data-play-add]')) element.hidden = request.following;
    dialog.querySelector<HTMLElement>('[data-play-following]')!.hidden = !request.following;
    const track = dialog.querySelector<HTMLElement>('[data-play-track]')!;
    track.textContent = request.title;
    track.hidden = request.title === '';
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>('button[type=submit]')?.focus();
  });
}
