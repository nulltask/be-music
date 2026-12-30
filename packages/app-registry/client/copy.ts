/** How long the button says it copied before it reads as before. */
export const COPIED_MS = 2000;

/** The parts of a copy button (`button[data-copy]`, src/pages/browse-pages.ts) the copy reads and changes. */
export interface CopyButton {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
}

/** The buttons that say they copied: how often they were pressed since, and what their tooltip read before. */
const saying = new WeakMap<CopyButton, { presses: number; tooltip: string }>();

/**
 * Copies a copy button's `data-copy` and says so: its tooltip reads its `data-copied` for a while, and `status`, a
 * live region, announces it. A copy the browser refuses changes nothing. Resolves to whether it copied.
 */
export async function copyFrom(
  button: CopyButton,
  status: { textContent: string | null } | null,
  writeText: (text: string) => Promise<void>,
  later: (run: () => void, ms: number) => void = setTimeout,
): Promise<boolean> {
  const value = button.getAttribute('data-copy');
  const copied = button.getAttribute('data-copied');
  if (value === null || copied === null) return false;
  try {
    await writeText(value);
  } catch {
    return false;
  }
  const said = saying.get(button);
  const presses = (said?.presses ?? 0) + 1;
  const tooltip = said?.tooltip ?? button.getAttribute('data-tooltip') ?? '';
  saying.set(button, { presses, tooltip });
  button.setAttribute('data-tooltip', copied);
  if (status !== null) status.textContent = copied;
  later(() => {
    // Pressed again meanwhile: that press's own wait ends it.
    if (saying.get(button)?.presses !== presses) return;
    saying.delete(button);
    button.setAttribute('data-tooltip', tooltip);
    if (status !== null) status.textContent = '';
  }, COPIED_MS);
  return true;
}

/** Copy buttons copy on a click. The listener sits on the root, so buttons a navigation brings in copy too. */
export function mountCopyButtons(root: Document): void {
  root.addEventListener('click', (event) => {
    const button =
      event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[data-copy]') : null;
    if (button === null) return;
    const status = button.nextElementSibling?.matches('[data-copy-status]') ? button.nextElementSibling : null;
    void copyFrom(button, status, (text) => navigator.clipboard.writeText(text));
  });
}
