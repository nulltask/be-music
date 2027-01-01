import { html, nothing } from 'lit';
import { messages } from './messages.ts';
import { renderOwned } from './owned.ts';
import { keepForm, keptStep } from './registration.ts';
import { askForRole, clearRoleRequest, roleMissing } from './rights-role.ts';

const bindings = new WeakMap<HTMLFormElement, AbortController>();

/** Keep the server form intact so all steps submit together, including after an in-place update. */
export function mountRegistrationSteps(root: Document) {
  const form = root.querySelector<HTMLFormElement>('#settings-form');
  const dialog = form?.closest('dialog');
  if (!form || !dialog) return;
  const nav = dialog.querySelector<HTMLElement>('[data-registration-steps]');
  const actions = dialog.querySelector<HTMLElement>('[data-registration-actions]');
  const submit = dialog.querySelector<HTMLButtonElement>('button[form="settings-form"]');
  if (!nav || !actions || !submit) return;
  bindings.get(form)?.abort();
  const controller = new AbortController();
  bindings.set(form, controller);
  const panels = [
    ...form.querySelectorAll<HTMLElement>('[data-information-panel],[data-rights-panel],[data-visibility-panel]'),
  ];
  const notes = dialog.querySelector<HTMLElement>('[data-registration-notes]');
  const section = form.closest('section');
  const t = messages();
  const labels = [t.information, ...t.steps.slice(1)];
  const last = panels.length - 1;
  const invalid = panels.findIndex((panel) => panel.querySelector('[aria-invalid="true"]'));
  const rights = panels.findIndex((panel) => panel.matches('[data-rights-panel]'));
  // An error comes first, then the step the author left.
  let step = invalid >= 0 ? invalid : Math.min(keptStep(form), roleMissing(form) ? rights : last);
  const move = (index: number, focus = true) => {
    // The steps after the rights wait for the uploader's role, which a hidden step could not ask for.
    const ask = index > rights && roleMissing(form);
    step = ask ? rights : index;
    panels.forEach((panel, i) => {
      panel.hidden = i !== step;
    });
    if (notes) notes.hidden = step !== last;
    submit.hidden = step !== last;
    if (section) section.scrollTop = 0;
    renderOwned(
      html`<div class="grid grid-cols-3 gap-1 text-sm">
        ${labels.map((label, i) => html`<button type="button" aria-current=${i === step ? 'step' : nothing} class="border-b-2 border-transparent pb-2 text-muted-foreground aria-[current=step]:border-primary aria-[current=step]:font-medium aria-[current=step]:text-foreground" @click=${() => move(i)}>${i + 1}. ${label}</button>`)}
      </div>`,
      nav,
    );
    renderOwned(
      html`<div class="flex justify-between gap-2">
        ${step > 0 ? html`<button type="button" class="btn" data-variant="outline" @click=${() => move(step - 1)}>${t.back}</button>` : nothing}
        ${step < last ? html`<button type="button" class="btn ml-auto" @click=${() => move(step + 1)}>${t.next}</button>` : nothing}
      </div>`,
      actions,
    );
    // The step is kept with the input, to come back to.
    if (focus) keepForm(form);
    if (ask) askForRole(form);
    else if (focus) nav.querySelector<HTMLElement>('[aria-current="step"]')?.focus();
  };

  form.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter' && !event.isComposing && step < last && event.target instanceof HTMLInputElement) {
        event.preventDefault();
        move(step + 1);
      }
    },
    { signal: controller.signal },
  );
  form.addEventListener('change', () => !roleMissing(form) && clearRoleRequest(form), { signal: controller.signal });
  form.addEventListener(
    'invalid',
    (event) => {
      const index = panels.findIndex((panel) => panel.contains(event.target as Node));
      if (index >= 0 && index !== step) move(index, false);
    },
    { capture: true, signal: controller.signal },
  );
  form.addEventListener(
    'htmx:before:request',
    (event) => {
      // The page's in-place updates hold the form's buttons until the answer (client/in-place.ts).
      if (submit.disabled) {
        event.preventDefault();
        return;
      }
      submit.setAttribute('aria-busy', 'true');
      nav.inert = actions.inert = true;
      form.addEventListener(
        'htmx:finally:request',
        () => {
          submit.removeAttribute('aria-busy');
          nav.inert = actions.inert = false;
        },
        { once: true },
      );
    },
    { signal: controller.signal },
  );
  move(step, false);
}
