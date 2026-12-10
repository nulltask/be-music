import { messages } from './messages.ts';

/**
 * The registration form beside an upload. The author may send it while the files are still on their way, so the
 * upload carries the draft on to its scan, its preparation and its visibility, and the page can be closed once the
 * files are sent. A form sent while the upload runs goes out with `fetch`, since a page navigation would stop the
 * upload, and the section the server answers with takes its place: the saved form, or the form with what to fix.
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

/**
 * Puts the new draft's registration form below `after`, from the draft's page, for an upload started where the page
 * has none (the registrations, Compilation and track pages). Nothing happens when the form is already there or the
 * draft page cannot be read or the upload has already stopped. The author can fill in the form on the draft page.
 */
export async function insertRegistrationForm(after: Element, draftId: string, uploading: () => boolean): Promise<void> {
  if (document.querySelector('section#settings') !== null) return;
  try {
    const response = await fetch(`/drafts/${draftId}`, { credentials: 'same-origin' });
    if (!response.ok) return;
    const pageHTML = await response.text();
    if (!uploading() || document.querySelector('section#settings') !== null) return;
    const section = settingsSectionOf(pageHTML);
    if (section !== null) after.after(section);
  } catch {
    // The draft page offers the same form.
  }
}

/**
 * Sends the registration form without leaving the page, and puts the section the server answers with in its place.
 * Returns whether the registration was saved.
 */
export async function sendRegistration(form: HTMLFormElement, submitter: HTMLElement | null): Promise<boolean> {
  const body = new FormData(form, submitter);
  const section = form.closest('section#settings');
  let response: Response;
  try {
    response = await fetch(form.action, { method: 'POST', body, credentials: 'same-origin' });
  } catch {
    return false;
  }
  const answer = settingsSectionOf(await response.text());
  const saved = response.ok && new URL(response.url).searchParams.get('notice') === 'saved';
  if (saved && answer !== null) {
    const status = document.createElement('p');
    status.className = 'text-sm';
    status.setAttribute('role', 'status');
    status.textContent = messages().registrationSaved;
    answer.querySelector('form')?.before(status);
  }
  if (section !== null && answer !== null) section.replaceWith(answer);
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
    for (const button of form.querySelectorAll('button')) button.disabled = true;
    void sendRegistration(form, submitter).then(onSent);
  });
}
