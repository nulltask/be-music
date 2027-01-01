import { html, nothing } from '@be-music/service-web-theme/server';
import type { UploadSessionView } from '../drafts/uploads.ts';
import { actionIcon } from './action-icon.ts';
import { formatBytes } from './format.ts';
import { IN_PLACE_SWAP, IN_PLACE_TARGET } from './in-place.ts';
import type { PageText } from './text.ts';

/** The files sent so far, folded away, with a way to remove the ones sent by mistake. */
export function fileList(t: PageText, draftId: string, uploads: readonly UploadSessionView[]) {
  if (uploads.length === 0) return nothing;
  return html`<details data-file-list>
    <summary class="cursor-pointer text-sm font-medium">${t.fileList(uploads.length)}</summary>
    <form
      class="mt-3 grid gap-3"
      method="post"
      action=${`/drafts/${draftId}/files/remove`}
      hx-post=${`/drafts/${draftId}/files/remove`}
      hx-target=${IN_PLACE_TARGET}
      hx-select=${IN_PLACE_TARGET}
      hx-swap=${IN_PLACE_SWAP}
    >
      <p class="text-muted-foreground text-sm">${t.fileListLead}</p>
      <ul class="grid max-h-96 gap-1 overflow-y-auto text-sm">
        ${uploads.map(
          (upload) =>
            html`<li>
              <label class="flex items-center gap-2"
                ><input class="input" type="checkbox" name="upload" value=${upload.id} />
                <code class="break-all">${upload.path}</code>
                <span class="text-muted-foreground shrink-0">${formatBytes(upload.expectedSize)}</span></label
              >
            </li>`,
        )}
      </ul>
      <div>
        <button class="btn" data-variant="outline" type="submit">${actionIcon('Trash2')} ${t.removeFiles}</button>
      </div>
    </form>
  </details>`;
}
