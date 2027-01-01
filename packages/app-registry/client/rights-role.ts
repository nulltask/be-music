/** The uploader's role toward a track, which src/pages/rights-role.ts starts without a choice. */
const radios = (form: HTMLFormElement) => [
  ...form.querySelectorAll<HTMLInputElement>('[data-role-choice] input[name="role"]:enabled'),
];

/** Shows or hides the request to choose a role. */
function markRole(form: HTMLFormElement, missing: boolean) {
  for (const radio of radios(form)) {
    if (missing) radio.setAttribute('aria-invalid', 'true');
    else radio.removeAttribute('aria-invalid');
  }
  const error = form.querySelector<HTMLElement>('[data-role-error]');
  if (error) error.hidden = !missing;
}

/** Whether the form asks for a role at all: an add-on's form, or one that is off, does not. */
export const takesRole = (form: HTMLFormElement): boolean => radios(form).length > 0;

/** Whether the form asks for a role and none is chosen. */
export function roleMissing(form: HTMLFormElement): boolean {
  return takesRole(form) && !radios(form).some((radio) => radio.checked);
}

/** Asks for the role beside its choices, which must be in view, until one is chosen. */
export function askForRole(form: HTMLFormElement): void {
  markRole(form, true);
  radios(form)[0]?.focus();
}

/** Takes the request back once it has its answer. */
export const clearRoleRequest = (form: HTMLFormElement): void => markRole(form, false);
