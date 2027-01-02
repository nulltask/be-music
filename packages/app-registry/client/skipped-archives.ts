import { html, nothing } from 'lit';
import { TriangleAlert } from 'lucide-static';
import { chartFormatOf } from '../src/scan/chart-format.ts';
import { messages } from './messages.ts';
import { renderOwned } from './owned.ts';
import { uploadIcon } from './upload-icon.ts';

/** Archives the browser cannot open; ZIP is read in the page (docs/registry-spec.md section 3.2). */
const UNSUPPORTED_ARCHIVES = /\.(rar|7z|lzh|lha|tar|gz|tgz)$/i;

/**
 * Leaves the archives nobody can play out of a BMS, as an older version kept beside it. Without a chart outside them
 * the BMS itself is likely in one, so `refused` names the first and nothing is uploaded, unless `chartElsewhere` says
 * that the pick has a track besides these files.
 */
export function withoutArchives<T extends { path: string }>(
  files: readonly T[],
  chartElsewhere = false,
): { files: T[]; skipped: string[] } | { refused: string } {
  const isArchive = ({ path }: T) => UNSUPPORTED_ARCHIVES.test(path);
  const [first, ...others] = files.filter(isArchive);
  if (first === undefined) return { files: [...files], skipped: [] };
  if (!chartElsewhere && !files.some(({ path }) => chartFormatOf(path) !== undefined)) return { refused: first.path };
  return { files: files.filter((file) => !isArchive(file)), skipped: [first, ...others].map(({ path }) => path) };
}

const SHOWN = 5;
const isZIP = (path: string) => /\.zip$/i.test(path);
const isUnsupported = (path: string) => UNSUPPORTED_ARCHIVES.test(path);

/** Names the archives and the media no chart names that an upload leaves out, or left out once it is over (`uploaded`). */
export function skippedArchivesNote(paths: readonly string[], uploaded = false) {
  if (paths.length === 0) return nothing;
  const t = messages();
  return html`<div class="flex items-start gap-2 rounded-md border p-3 text-sm" role="status" data-skipped-archives>
    <span class="shrink-0">${uploadIcon(TriangleAlert)}</span>
    <div class="grid min-w-0 gap-1">
      <p class="font-medium">${uploaded ? t.archivesSkipped : t.archivesLeftOut}</p>
      <ul class="text-muted-foreground">
        ${paths.slice(0, SHOWN).map((path) => html`<li class="break-all">${path}</li>`)}
        ${paths.length > SHOWN ? html`<li>${t.restMore(paths.length - SHOWN)}</li>` : nothing}
      </ul>
      ${paths.some(isUnsupported) ? html`<p>${t.archivesHint}</p>` : nothing}
      ${paths.some(isZIP) ? html`<p>${t.zipsHint}</p>` : nothing}
      ${paths.some((path) => !isZIP(path) && !isUnsupported(path)) ? html`<p>${t.unreferencedHint}</p>` : nothing}
    </div>
  </div>`;
}

const keyOf = (draftId: string) => `registry-skipped-archives:${draftId}`;

/** Keeps the names for the draft's page, which opens as soon as the upload is over; none forgets an earlier upload's. */
export function keepSkippedArchives(draftId: string, paths: readonly string[]): void {
  try {
    if (paths.length === 0) sessionStorage.removeItem(keyOf(draftId));
    else sessionStorage.setItem(keyOf(draftId), JSON.stringify(paths));
  } catch {
    // Without browser storage the names were shown during the upload only.
  }
}

/** Shows on a draft's page which files its last upload in this tab left out. */
export function showSkippedArchives(root: ParentNode): void {
  const place = root.querySelector<HTMLElement>('[data-skipped-archives-of]');
  if (place === null) return;
  let paths: unknown;
  try {
    paths = JSON.parse(sessionStorage.getItem(keyOf(place.dataset['skippedArchivesOf']!)) ?? '[]');
  } catch {
    return;
  }
  if (!Array.isArray(paths) || paths.length === 0) return;
  place.hidden = false;
  renderOwned(skippedArchivesNote(paths.map(String), true), place);
}
