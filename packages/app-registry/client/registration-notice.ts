import { forgetRegistration, isRegistrationAction, keepForm, keepsInput, registrationForms } from './registration.ts';
import { mountRegistrationSteps } from './registration-steps.ts';
import { formsOnTheirWay } from './reload.ts';
import { uploadsPending } from './upload-dock.ts';

/** A draft's delete form: `/drafts/:id/delete`. */
const DELETE_ACTION = /\/drafts\/[0-9a-f-]{36}\/delete$/;

/**
 * Says beside the buttons that open the registration (src/pages/settings-opener.ts) that the tab keeps an input that
 * was not sent. The notice stands once, at the last of them, which is the page's next step.
 */
export function showUnsentRegistration(root: Document): void {
  // While the page polls for a job, the input waits to be put back (client/registration.ts).
  const unsent = root.querySelector('[data-poll]') === null && registrationForms(root).some(keepsInput);
  const openers = [...root.querySelectorAll<HTMLElement>('[data-settings-opener]')];
  const show = (opener: HTMLElement, selector: string, shown: boolean) => {
    const part = opener.querySelector<HTMLElement>(selector);
    if (part) part.hidden = !shown;
  };
  openers.forEach((opener, index) => {
    const last = index === openers.length - 1;
    show(opener, '[data-unsent-notice]', unsent && last);
    show(opener, '[data-discard-registration]', unsent && last);
    show(opener, '[data-opener-label]', !unsent);
    show(opener, '[data-resume-label]', unsent);
  });
}

const formOf = (target: EventTarget | null): HTMLFormElement | null =>
  target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement
    ? target.form
    : null;

/** Keeps the registration at each input, and discards it on request. The listeners serve every page of the tab. */
export function mountRegistrationKeeper(root: Document): void {
  const keep = (event: Event) => {
    const form = formOf(event.target);
    if (form === null || !isRegistrationAction(new URL(form.action, location.origin).pathname)) return;
    keepForm(form);
    showUnsentRegistration(root);
  };
  root.addEventListener('input', keep);
  root.addEventListener('change', keep);
  root.addEventListener('submit', (event) => {
    const form = event.target;
    if (event.defaultPrevented || !(form instanceof HTMLFormElement)) return;
    if (!DELETE_ACTION.test(new URL(form.action, location.origin).pathname)) return;
    for (const registration of registrationForms(root)) forgetRegistration(registration);
  });
  root.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('[data-discard-registration]') : null;
    if (button === null) return;
    const forms = registrationForms(root);
    for (const form of forms) forgetRegistration(form);
    // A refused form came back with what was sent as its own values: only the server's page has the others.
    if (
      forms.some((form) => form.querySelector('[data-form-error]') !== null) &&
      !uploadsPending() &&
      formsOnTheirWay.size === 0
    ) {
      location.reload();
      return;
    }
    for (const form of forms) {
      form.reset();
      // What depends on a choice, such as the settings of a public track, follows the values that came back.
      for (const choice of form.querySelectorAll('input[type="radio"]:checked, select'))
        choice.dispatchEvent(new Event('change', { bubbles: true }));
    }
    mountRegistrationSteps(root);
    showUnsentRegistration(root);
    button.closest('[data-settings-opener]')?.querySelector<HTMLElement>('[data-dialog-open]')?.focus();
  });
}
