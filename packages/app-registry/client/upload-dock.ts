import { html, render } from 'lit';
import { messages } from './messages.ts';

/**
 * Keeps an upload going while the author moves to another page (client/navigation.ts). Before the page is swapped,
 * an upload with work left moves, as it is, into the dock (`#upload-dock`, which htmx keeps across swaps with
 * `hx-preserve`); its requests and Lit state go on. When the author comes back to the page that holds it, it takes
 * the place of that page's fresh upload controls again.
 */

/** An upload the page mounted (client/upload.ts). */
export interface LiveUpload {
  /** The upload's controls and status (`[data-upload]`). */
  root: HTMLElement;
  /** The bulk progress list beside it (`[data-bulk-progress]`), when the upload uses one. */
  list: HTMLElement | null;
  /** Whether it is at work: reading, sending or committing files, or running a batch. */
  active(): boolean;
  /** Whether it has work the author would lose: files being read or sent, or sent files not yet committed. */
  pending(): boolean;
  /** Where it belongs: a bulk upload to the page it started on, a single one to its draft once it has one. */
  home(): UploadHome;
}

/** The page an upload belongs to: its draft's, or the page it started on while it has no single draft. */
export interface UploadHome {
  draftId: string;
  path: string;
}

/** Whether a page's upload controls are the ones `home` was mounted from. */
export function isHomeOf(home: UploadHome, slot: { draftId: string; path: string }): boolean {
  if (home.draftId !== '') return slot.draftId === home.draftId;
  return slot.draftId === '' && slot.path === home.path;
}

/** The link the dock offers back to an upload's page. */
export const homeHref = (home: UploadHome) => (home.draftId === '' ? home.path : `/drafts/${home.draftId}`);

const live = new Set<LiveUpload>();
const docked = new Map<LiveUpload, HTMLElement>();

export function keepUpload(upload: LiveUpload): LiveUpload {
  live.add(upload);
  return upload;
}

/** Whether `root` belongs to an upload the page already runs. */
export const isLive = (root: Element) => [...live].some((upload) => upload.root === root);

/** Whether the upload sits in the dock, away from its page: it then neither reloads nor rewrites the URL. */
export const isDocked = (upload: LiveUpload) => docked.has(upload);

/** Whether an upload other than `except` has work left, which a reload of the page would lose. */
export const uploadsPending = (except?: LiveUpload) =>
  [...live].some((upload) => upload !== except && upload.pending());

const dockElement = () => document.getElementById('upload-dock');

function showDock(dock: HTMLElement) {
  dock.hidden = docked.size === 0;
}

/**
 * Before the page is swapped: an upload at work moves to the dock; the others go with their page, as on a page load.
 * A docked upload stays while it has work left, even paused, and leaves once it finished.
 */
export function dockUploads(): void {
  const dock = dockElement();
  for (const upload of live) {
    const entry = docked.get(upload);
    if (entry !== undefined) {
      // A docked upload that finished leaves the dock once the author moves on.
      if (!upload.pending()) {
        entry.remove();
        docked.delete(upload);
        live.delete(upload);
      }
      continue;
    }
    if (dock === null || !upload.root.isConnected || !upload.active()) {
      live.delete(upload);
      continue;
    }
    const header = document.createElement('div');
    const content = document.createElement('div');
    content.className = 'grid gap-3';
    const added = document.createElement('section');
    added.className = 'grid gap-3';
    added.append(header, content);
    const t = messages();
    render(
      html`<div class="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p class="font-medium">${t.dockedUpload}</p>
        <a class="underline underline-offset-4" href=${homeHref(upload.home())}>${t.openUploadPage}</a>
      </div>`,
      header,
    );
    content.append(upload.root);
    if (upload.list !== null) content.append(upload.list);
    dock.append(added);
    docked.set(upload, added);
  }
  if (dock !== null) showDock(dock);
}

/** After a new page is in: an upload whose page this is takes the place of the page's fresh controls. */
export function returnUploads(): void {
  const dock = dockElement();
  for (const [upload, entry] of docked) {
    const home = upload.home();
    const slot = [...document.querySelectorAll<HTMLElement>('[data-upload]')].find(
      (element) =>
        !isLive(element) && isHomeOf(home, { draftId: element.dataset['draftId'] ?? '', path: location.pathname }),
    );
    if (slot === undefined) continue;
    slot.replaceWith(upload.root);
    if (upload.list !== null) {
      const list = [...document.querySelectorAll<HTMLElement>('[data-bulk-progress]')].find(
        (element) => element.closest('#upload-dock') === null,
      );
      list?.replaceWith(upload.list);
    }
    entry.remove();
    docked.delete(upload);
  }
  if (dock !== null) showDock(dock);
}
