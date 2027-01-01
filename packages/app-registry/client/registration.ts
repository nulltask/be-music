/**
 * The draft page's registration form, in a dialog beside the upload. The author may fill it in and send it while the
 * files are still on their way, so the upload carries the draft on to its scan, its preparation and its visibility, and
 * the page can be closed once the files are sent. It goes out in place like every form of the page (client/in-place.ts).
 */

/** The settings form's path: `/drafts/:id/settings`. */
const SETTINGS_ACTION = /\/drafts\/[0-9a-f-]{36}\/settings$/;

/** Whether a form posting to `pathname` is a draft's registration form. */
export const isRegistrationAction = (pathname: string) => SETTINGS_ACTION.test(pathname);

/** Whether `control` holds something else than the page came with. */
function isEdited(control: Element): boolean {
  if (control instanceof HTMLInputElement) {
    if (control.type === 'checkbox' || control.type === 'radio') return control.checked !== control.defaultChecked;
    return control.value !== control.defaultValue;
  }
  if (control instanceof HTMLTextAreaElement) return control.value !== control.defaultValue;
  if (!(control instanceof HTMLSelectElement)) return false;
  const options = [...control.options];
  // A list without a chosen option starts on its first one.
  const byDefault = options.some((option) => option.defaultSelected);
  return options.some((option, index) => option.selected !== (byDefault ? option.defaultSelected : index === 0));
}

/**
 * Whether the page has a registration that the server does not hold, which loading the page again would lose: one the
 * author changed and has not sent, or one the server refused, whose fields came back with what was sent. A saved one
 * came back with what the server holds.
 */
export function hasUnsentRegistration(root: ParentNode): boolean {
  return registrationForms(root).some((form) => unsentControls(form).length > 0);
}

const registrationForms = (root: ParentNode) =>
  [...root.querySelectorAll('form')].filter((form) => isRegistrationAction(actionOf(form)));

const actionOf = (form: HTMLFormElement) => new URL(form.action, location.origin).pathname;

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const isField = (control: Element): control is Field =>
  control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement || control instanceof HTMLSelectElement;

/** The fields the server does not hold: the ones changed, or all of them in a form it refused. */
function unsentControls(form: HTMLFormElement): Field[] {
  const refused = form.querySelector('[data-form-error]') !== null;
  return [...form.elements].filter(isField).filter((control) => refused || isEdited(control));
}

const isChoice = (control: Field): control is HTMLInputElement =>
  control instanceof HTMLInputElement && (control.type === 'checkbox' || control.type === 'radio');

interface KeptField {
  name: string;
  value: string;
  /** Whether a checkbox or a radio button was chosen. */
  checked?: boolean;
}

const keptKey = (form: HTMLFormElement) => `be-music-registry:registration:${actionOf(form)}`;

/**
 * Keeps what the author typed into the registration and did not send over a reload of this tab, for
 * {@link restoreRegistration}. Returns whether all of it was kept.
 */
export function keepRegistration(root: ParentNode): boolean {
  try {
    for (const form of registrationForms(root)) {
      const fields = unsentControls(form)
        .filter((control) => control.name !== '' && control.type !== 'hidden')
        .map((control): KeptField => ({
          name: control.name,
          value: control.value,
          ...(isChoice(control) ? { checked: control.checked } : {}),
        }));
      if (fields.length > 0) sessionStorage.setItem(keptKey(form), JSON.stringify(fields));
    }
    return true;
  } catch {
    // Storage is full or off: the page keeps the fields, and does not reload.
    return false;
  }
}

/**
 * Puts what {@link keepRegistration} kept back into the registration, once. It waits while the page polls for a job,
 * since each update would put the server's values back.
 */
export function restoreRegistration(root: ParentNode): void {
  if (root.querySelector('[data-poll]') !== null) return;
  for (const form of registrationForms(root)) {
    let kept: string | null = null;
    try {
      kept = sessionStorage.getItem(keptKey(form));
      sessionStorage.removeItem(keptKey(form));
    } catch {
      // Storage is off, so nothing was kept.
    }
    if (kept === null) continue;
    const controls = [...form.elements].filter(isField);
    for (const { name, value, checked } of JSON.parse(kept) as KeptField[]) {
      const control = controls.find(
        (other) => other.name === name && (checked === undefined || (isChoice(other) && other.value === value)),
      );
      if (control === undefined) continue;
      if (isChoice(control)) control.checked = checked ?? false;
      else control.value = value;
      control.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
}
