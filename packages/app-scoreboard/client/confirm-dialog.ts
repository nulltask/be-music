import { dialogCloseTemplate } from '@be-music/service-web-theme/client';
import { html, nothing, render } from 'lit';

/**
 * Asks before an action that cannot be taken back, in a dialog of its own. Resolves to whether the player confirmed;
 * Escape, the close button and the cancel button, which takes the focus first, answer no.
 */
export async function confirmAction(question: {
  title: string;
  description?: string;
  cancel: string;
  confirm: string;
}): Promise<boolean> {
  const { title, description, cancel, confirm } = question;
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog';
  dialog.setAttribute('aria-labelledby', 'confirm-title');
  if (description !== undefined) dialog.setAttribute('aria-describedby', 'confirm-description');
  render(
    html`<div>
      <header>
        <h2 id="confirm-title" class="wrap-anywhere">${title}</h2>
        ${description === undefined ? nothing : html`<p id="confirm-description">${description}</p>`}
      </header>
      <footer>
        <button class="btn" data-variant="outline" type="button" autofocus @click=${() => dialog.close()}>
          ${cancel}
        </button>
        <button class="btn" data-variant="destructive" type="button" @click=${() => dialog.close('confirm')}>
          ${confirm}
        </button>
      </footer>
      ${dialogCloseTemplate(cancel)}
    </div>`,
    dialog,
  );
  document.body.append(dialog);
  try {
    dialog.showModal();
    await new Promise<void>((resolve) => dialog.addEventListener('close', () => resolve(), { once: true }));
    return dialog.returnValue === 'confirm';
  } finally {
    dialog.remove();
  }
}
