import { html, nothing, render } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { GripVertical } from 'lucide-static';

export interface DragItem {
  title: string;
  detail?: string;
}

// Keep the preview outside the list so moving it cannot affect hit testing or duplicate any form controls.
export function dragPreview(position: number, item: DragItem) {
  const host = document.createElement('div');
  host.dataset.dragPreview = '';
  host.setAttribute('aria-hidden', 'true');
  host.className = 'pointer-events-none fixed top-0 left-0 z-50 w-fit max-w-[min(24rem,calc(100vw-1rem))] select-none';
  render(
    html`<div
      class="bg-background text-foreground flex items-center gap-2 rounded-lg border px-3 py-2 text-sm shadow-lg"
    >
      <span class="text-muted-foreground inline-flex shrink-0 items-center gap-1 text-xs tabular-nums [&>svg]:size-4"
        >${unsafeHTML(GripVertical)} #${position}</span
      >
      <div class="min-w-0">
        <div class="truncate font-medium">${item.title}</div>
        ${item.detail ? html`<div class="text-muted-foreground truncate text-xs">${item.detail}</div>` : nothing}
      </div>
    </div>`,
    host,
  );
  document.body.append(host);
  const { width, height } = host.getBoundingClientRect();
  return {
    place(x: number, y: number) {
      const left = Math.max(8, Math.min(x - 20, window.innerWidth - width - 8));
      // Leave the insertion line visible and keep the card above a finger whenever possible.
      const top = y >= height + 32 ? y - height - 24 : y + 24;
      host.style.transform = `translate3d(${left}px,${top}px,0)`;
    },
    remove() {
      host.remove();
    },
  };
}
