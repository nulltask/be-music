import { html, render } from 'lit';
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

/** Holds each post to the Registry until the session is good for it. */
export function guardForms(root: Document) {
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
      void ensureSession(sessionExpiry, renewSession, Date.now())
        .then((ready) => {
          showSignedOut(form, !ready);
          if (!ready) return;
          checked.add(form);
          try {
            form.requestSubmit(submitter);
          } finally {
            checked.delete(form);
          }
        })
        .finally(() => waiting.delete(form));
    },
    true,
  );
}
