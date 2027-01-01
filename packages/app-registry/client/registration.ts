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

export const registrationForms = (root: ParentNode) =>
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

/** What this tab keeps of a registration: the fields the author changed, and the step they were at. */
interface KeptRegistration {
  fields: KeptField[];
  step: number;
}

const keptKey = (form: HTMLFormElement) => `be-music-registry:registration:${actionOf(form)}`;

function keptOf(form: HTMLFormElement): KeptRegistration | undefined {
  try {
    const kept = JSON.parse(sessionStorage.getItem(keptKey(form)) ?? 'null') as KeptRegistration | null;
    return Array.isArray(kept?.fields) ? kept : undefined;
  } catch {
    // Storage is off, so nothing was kept.
    return undefined;
  }
}

/** Whether the page takes no input now: a job holds the draft, or it is registered. */
const isLocked = (form: HTMLFormElement) =>
  form.querySelector<HTMLFieldSetElement>(':scope > fieldset')?.disabled === true;

const isSame = (control: Field, { name, value, checked }: KeptField) =>
  control.name === name && (checked === undefined || (isChoice(control) && control.value === value));

/** The step in view (client/registration-steps.ts), or the one kept while the page has not set the steps up yet. */
function stepOf(form: HTMLFormElement): number {
  const panels = [
    ...form.querySelectorAll<HTMLElement>('[data-information-panel],[data-rights-panel],[data-visibility-panel]'),
  ];
  if (!panels.some((panel) => panel.hidden)) return keptOf(form)?.step ?? 0;
  return Math.max(
    0,
    panels.findIndex((panel) => !panel.hidden),
  );
}

/**
 * Keeps in this tab what the author typed into the registration and did not send, for {@link restoreRegistration}. Only
 * the fields they changed are kept, so the others follow the charts after a new check. Returns whether all of it was
 * kept.
 */
export function keepRegistration(root: ParentNode): boolean {
  return registrationForms(root).every(keepForm);
}

export function keepForm(form: HTMLFormElement): boolean {
  if (isLocked(form)) return true;
  // A refused form came back with what was sent as its own values, so the fields kept before tell what was changed.
  const before = form.querySelector('[data-form-error]') === null ? undefined : keptOf(form);
  const controls =
    before === undefined
      ? unsentControls(form)
      : [...form.elements]
          .filter(isField)
          .filter((control) => isEdited(control) || before.fields.some((field) => isSame(control, field)));
  const fields = controls
    .filter((control) => control.name !== '' && control.type !== 'hidden')
    .map((control): KeptField => ({
      name: control.name,
      value: control.value,
      ...(isChoice(control) ? { checked: control.checked } : {}),
    }));
  try {
    if (fields.length === 0) sessionStorage.removeItem(keptKey(form));
    else
      sessionStorage.setItem(keptKey(form), JSON.stringify({ fields, step: stepOf(form) } satisfies KeptRegistration));
    return true;
  } catch {
    // Storage is full or off: the page keeps the fields, and does not reload.
    return fields.length === 0;
  }
}

/** Drops what this tab kept of a registration: it was sent or discarded, or its draft is deleted. */
export function forgetRegistration(form: HTMLFormElement): void {
  try {
    sessionStorage.removeItem(keptKey(form));
  } catch {
    // Storage is off, so nothing was kept.
  }
}

/** Whether this tab keeps an input of `form` that the author can go on with. */
export const keepsInput = (form: HTMLFormElement): boolean => !isLocked(form) && keptOf(form) !== undefined;

/** The step to open `form` at: the one the author left, if the tab keeps their input. */
export const keptStep = (form: HTMLFormElement): number => (isLocked(form) ? 0 : (keptOf(form)?.step ?? 0));

/**
 * Puts what {@link keepRegistration} kept back into the registration. It waits while the page polls for a job, since
 * each update would put the server's values back.
 */
export function restoreRegistration(root: ParentNode): void {
  if (root.querySelector('[data-poll]') !== null) return;
  for (const form of registrationForms(root)) {
    const kept = isLocked(form) ? undefined : keptOf(form);
    if (kept === undefined) continue;
    const controls = [...form.elements].filter(isField);
    const changed: Field[] = [];
    for (const field of kept.fields) {
      const control = controls.find((other) => isSame(other, field));
      if (control === undefined) continue;
      if (isChoice(control)) {
        if (control.checked === (field.checked ?? false)) continue;
        control.checked = field.checked ?? false;
      } else {
        if (control.value === field.value) continue;
        control.value = field.value;
      }
      changed.push(control);
    }
    // Only now, since the page keeps the form again at each change.
    for (const control of changed) control.dispatchEvent(new Event('change', { bubbles: true }));
  }
}
