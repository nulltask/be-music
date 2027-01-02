import { html, render } from 'lit';
import { showActivity } from '@be-music/service-web-theme/client';
import { messages } from './messages.ts';
import { ensureSession, renewInFrame, sessionExpiry, sharedRenewal, SIGN_IN_AGAIN_PATH } from './session.ts';

/**
 * Keeping the author pages' forms signed in. A session ends after at most ten minutes, and a form posted after that
 * lands on the sign-in page and loses what was typed: only a page navigation signs in again on its own. So a form that
 * posts to the Registry first renews an ending session in the hidden frame, and posts once the session is good. When
 * the silent sign-in does not work, the form stays as it is and asks the author to sign in again in another tab.
 */

interface FormTarget {
  method: string;
  action: string;
}

/** Whether a form posts to the Registry's own pages, which need the session; sign-in and sign-out routes do not. */
export function postsWithSession(form: FormTarget, origin: string): boolean {
  if (form.method.toLowerCase() !== 'post') return false;
  let target: URL;
  try {
    target = new URL(form.action, origin);
  } catch {
    return false;
  }
  return target.origin === origin && !target.pathname.startsWith('/api/auth/');
}

const renewSession = sharedRenewal(renewInFrame);

/** Shows, above the form's submit buttons, that the session ended; nothing when `signedOut` is false. */
function showSignedOut(form: HTMLFormElement, signedOut: boolean) {
  let alert = form.querySelector<HTMLElement>(':scope > [data-session-alert]');
  if (!signedOut) {
    alert?.remove();
    return;
  }
  if (alert === null) {
    alert = document.createElement('div');
    alert.dataset.sessionAlert = '';
    alert.setAttribute('role', 'alert');
    alert.className = 'alert';
    alert.dataset.variant = 'destructive';
    form.prepend(alert);
  }
  const t = messages();
  render(
    html`<section>
      <p>${t.formSignedOut} <a href=${SIGN_IN_AGAIN_PATH} target="_blank" rel="noopener">${t.signInAgain}</a></p>
    </section>`,
    alert,
  );
}

/** A form's submit button, also one outside it that names it with `form`, as a dialog's footer does. */
const submitButton = (form: HTMLFormElement): HTMLButtonElement | null =>
  [...form.elements].find(
    (element): element is HTMLButtonElement => element instanceof HTMLButtonElement && element.type === 'submit',
  ) ?? null;

/** Holds each post to the Registry until the session is good for it. */
export function guardForms(root: Document) {
  const resetConfirmation = (form: HTMLFormElement) => {
    form.querySelector<HTMLInputElement>('input[name="confirm"]')!.checked = false;
    form.inert = false;
    const button = form.querySelector<HTMLButtonElement>('[data-confirm-action]')!;
    button.disabled = true;
    button.removeAttribute('aria-busy');
  };
  root.addEventListener('change', (event) => {
    const input = event.target;
    if (
      !(input instanceof HTMLInputElement) ||
      !input.form?.matches('[data-destructive-form]') ||
      input.name !== 'confirm'
    )
      return;
    const button = input.form.querySelector<HTMLButtonElement>('[data-confirm-action]')!;
    if (!button.hasAttribute('aria-busy')) button.disabled = !input.checked;
  });
  root.addEventListener(
    'close',
    (event) => {
      if (event.target instanceof HTMLDialogElement) {
        const form = event.target.querySelector<HTMLFormElement>('form[data-destructive-form]');
        if (form) resetConfirmation(form);
      }
    },
    true,
  );
  // The dialog's close button sits outside the form being sent, so it is held like Escape.
  root.addEventListener(
    'submit',
    (event) => {
      if (!(event.target instanceof HTMLFormElement) || !event.target.matches('[data-dialog-close]')) return;
      if (event.target.closest('dialog')?.querySelector('[data-confirm-action][aria-busy]')) event.preventDefault();
    },
    true,
  );
  root.addEventListener(
    'cancel',
    (event) => {
      if (event.target instanceof HTMLDialogElement && event.target.querySelector('[data-confirm-action][aria-busy]'))
        event.preventDefault();
    },
    true,
  );
  root.defaultView?.addEventListener('pageshow', () => {
    for (const form of root.querySelectorAll<HTMLFormElement>('form[data-destructive-form]')) resetConfirmation(form);
    for (const form of root.querySelectorAll<HTMLFormElement>('form[data-update]')) {
      const button = submitButton(form);
      if (!button?.hasAttribute('aria-busy')) continue;
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });
  const checked = new WeakSet<HTMLFormElement>();
  const waiting = new WeakSet<HTMLFormElement>();
  // Capturing, it runs before htmx sends a form in place (client/in-place.ts), and holds the form back until then.
  root.addEventListener(
    'submit',
    (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || event.defaultPrevented) return;
      if (checked.has(form) || !postsWithSession(form, location.origin)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (waiting.has(form)) return;
      waiting.add(form);
      const submitter = event.submitter instanceof HTMLElement ? event.submitter : null;
      const destructive = form.hasAttribute('data-destructive-form');
      const navigating = destructive || form.hasAttribute('data-update');
      const busyButton = navigating
        ? destructive
          ? form.querySelector<HTMLButtonElement>('[data-confirm-action]')
          : submitButton(form)
        : form.id === 'settings-form' && submitter instanceof HTMLButtonElement
          ? submitter
          : null;
      if (busyButton?.disabled) {
        waiting.delete(form);
        return;
      }
      if (destructive) form.inert = true;
      if (busyButton) {
        busyButton.disabled = true;
        busyButton.setAttribute('aria-busy', 'true');
      }
      const finish = showActivity();
      void ensureSession(sessionExpiry, renewSession, Date.now())
        .catch(() => false)
        .then((ready) => {
          if (destructive && !form.closest('dialog')?.open) return;
          if (destructive && !ready) form.inert = false;
          if (busyButton && (!ready || !navigating)) {
            busyButton.disabled = false;
            busyButton.removeAttribute('aria-busy');
          }
          showSignedOut(form, !ready);
          if (!ready) return;
          checked.add(form);
          try {
            form.requestSubmit(navigating ? undefined : submitter);
          } finally {
            checked.delete(form);
          }
        })
        .finally(() => {
          waiting.delete(form);
          finish();
        });
    },
    true,
  );
}
