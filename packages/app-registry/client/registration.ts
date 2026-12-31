import { mountRegistrationSteps } from './registration-steps.ts';
import { messages } from './messages.ts';

/**
 * The draft page's registration form, in a dialog beside the upload. The author may send it while the files are still
 * on their way, so the upload carries the draft on to its scan, its preparation and its visibility, and the page can
 * be closed once the files are sent. A form sent while the upload runs goes out with `fetch`, since a page navigation would stop the
 * upload, and the section the server answers with takes its place: the saved form, or the form with what to fix. A form
 * that got no such answer stays as it was filled in and says that it was not sent.
 */

/** The settings form's path: `/drafts/:id/settings`. */
const SETTINGS_ACTION = /\/drafts\/[0-9a-f-]{36}\/settings$/;

/** Whether a form posting to `pathname` is a draft's registration form. */
export const isRegistrationAction = (pathname: string) => SETTINGS_ACTION.test(pathname);

/** Whether `form` is a draft's registration form. */
export function isRegistrationForm(form: HTMLFormElement): boolean {
  return isRegistrationAction(new URL(form.action, location.origin).pathname);
}

/** The `#settings` section of a page's HTML, or null when it has none. */
export function settingsSectionOf(pageHTML: string): HTMLElement | null {
  const page = new DOMParser().parseFromString(pageHTML, 'text/html');
  return page.querySelector<HTMLElement>('section#settings');
}

/** Shows above the form's fields that it was not sent; takes that away when `notSent` is false. */
function showNotSent(form: HTMLFormElement, notSent: boolean): void {
  form.querySelector(':scope > [data-not-sent]')?.remove();
  if (!notSent) return;
  const alert = document.createElement('div');
  alert.dataset.notSent = '';
  alert.className = 'alert';
  alert.dataset.variant = 'destructive';
  alert.setAttribute('role', 'alert');
  const text = document.createElement('section');
  text.textContent = messages().registrationNotSent;
  alert.append(text);
  form.prepend(alert);
  // The button is in the dialog's footer, below the fields. Nearest would leave the alert against the dialog's edge.
  alert.scrollIntoView({ block: 'center' });
}

/**
 * Sends the registration form without leaving the page, and puts the section the server answers with in its place.
 * Returns whether the registration was saved. Without an answer (the connection broke, the server failed), the form
 * says so.
 */
export async function sendRegistration(form: HTMLFormElement, submitter: HTMLElement | null): Promise<boolean> {
  const body = new FormData(form, submitter);
  showNotSent(form, false);
  let saved = false;
  let answer: HTMLElement | null = null;
  try {
    const response = await fetch(form.action, { method: 'POST', body, credentials: 'same-origin' });
    saved = response.ok && new URL(response.url).searchParams.get('notice') === 'saved';
    answer = settingsSectionOf(await response.text());
  } catch {
    // The connection broke: before the form arrived, or while the answer to a saved one was read.
  }
  if (answer !== null) {
    form.closest('section#settings')?.replaceWith(answer);
    mountRegistrationSteps(document);
  }
  if (saved) {
    const status = document.createElement('p');
    status.className = 'text-sm';
    status.setAttribute('role', 'status');
    status.textContent = messages().registrationSaved;
    (answer?.querySelector('form') ?? form).before(status);
  } else if (answer === null) showNotSent(form, true);
  return saved;
}

/**
 * Sends the registration form in place while `uploading()` holds, so the upload goes on. Runs after the session
 * guard (client/forms.ts), which posts the form again once the session is good.
 */
export function holdRegistrationWhileUploading(
  root: Document,
  uploading: () => boolean,
  onSent: (saved: boolean) => void,
): void {
  root.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || event.defaultPrevented || !uploading()) return;
    if (!isRegistrationForm(form)) return;
    event.preventDefault();
    const submitter = event.submitter instanceof HTMLElement ? event.submitter : null;
    if (form.getAttribute('aria-busy') === 'true') return;
    form.setAttribute('aria-busy', 'true');
    submitter?.setAttribute('aria-busy', 'true');
    // Reads the form first: a button that is off would leave its value (`intent`) out.
    const sending = sendRegistration(form, submitter);
    // The form's own buttons and the one in the dialog's footer, which outlives the form the server's answer replaces.
    const buttons = [...form.elements].filter(
      (element): element is HTMLButtonElement => element instanceof HTMLButtonElement && !element.disabled,
    );
    for (const button of buttons) button.disabled = true;
    void sending.then((saved) => {
      form.removeAttribute('aria-busy');
      submitter?.removeAttribute('aria-busy');
      for (const button of buttons) button.disabled = false;
      onSent(saved);
    });
  });
}
