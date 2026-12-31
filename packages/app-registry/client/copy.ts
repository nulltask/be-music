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
 * live region, announces it. A refused copy can display manual instructions. Resolves to whether it copied.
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
  const manual = button.getAttribute('data-manual');
  if (manual && status) status.textContent = manual;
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
    // Keep the ID available even while a browser waits for clipboard permission.
    const id = button.parentElement?.querySelector('[data-release-id]');
    if (id) root.getSelection()?.selectAllChildren(id);
    void copyFrom(button, status, (text) => navigator.clipboard.writeText(text));
  });
}

/** Select the entire snippet for manual copying if the clipboard is unavailable or blocked. */
export async function copyEmbedCode(
  field: Pick<HTMLTextAreaElement, 'value' | 'focus' | 'select'>,
  write: (value: string) => Promise<void>,
): Promise<boolean> {
  try {
    await write(field.value);
    return true;
  } catch {
    field.focus();
    field.select();
    return false;
  }
}
