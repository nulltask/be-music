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
  return [...root.querySelectorAll('form')].some(
    (form) =>
      isRegistrationAction(new URL(form.action, location.origin).pathname) &&
      (form.querySelector('[data-form-error]') !== null || [...form.elements].some(isEdited)),
  );
}
