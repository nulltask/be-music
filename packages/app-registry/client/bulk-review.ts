import { html, nothing } from 'lit';
import { Check, Folder, Upload } from 'lucide-static';
import { messages } from './messages.ts';
import { renderOwned } from './owned.ts';
import { askForRole, clearRoleRequest, roleMissing, takesRole } from './rights-role.ts';
import { skippedArchivesNote } from './skipped-archives.ts';
import { uploadIcon } from './upload-icon.ts';

export function syncPublicSettings(form: HTMLFormElement) {
  const settings = form.querySelector<HTMLFieldSetElement>('[data-public-settings]');
  if (settings) settings.disabled = !form.querySelector('input[name="releaseVisibility"][value="public"]:checked');
}

const VISIBILITIES = ['public', 'unlisted', 'private'] as const;

/** Keep the server-rendered controls as a single editor. Only changed tracks override shared defaults. */
export function reviewTracks(form: HTMLFormElement, items: { folder: string }[], skipped: readonly string[] = []) {
  const t = messages();
  const panel = form.querySelector<HTMLElement>('[data-bulk-folders]')!;
  const actions = form.querySelector<HTMLElement>('[data-bulk-actions]')!;
  const rights = form.querySelector<HTMLElement>('[data-rights-panel]')!;
  const visibility = form.querySelector<HTMLElement>('[data-visibility-panel]')!;
  const terms = form.querySelector<HTMLElement>('[data-bulk-terms]')!;
  let step = 0;
  const prefix = items[0]!.folder.split('/');
  prefix.pop();
  while (prefix.length && !items.every(({ folder }) => folder.startsWith(prefix.join('/') + '/'))) prefix.pop();
  const names = items.map(({ folder }) => (prefix.length ? folder.slice(prefix.join('/').length + 1) : folder));
  const edits = new Map<number, FormData>();
  const permissions = form.querySelector<HTMLFieldSetElement>('[data-public-settings]');
  // Remember inactive values for each track. Only the final submission drops them.
  function readSettings() {
    if (permissions) permissions.disabled = false;
    const values = new FormData(form);
    syncPublicSettings(form);
    return values;
  }
  let common = readSettings();
  let selected = -1;
  let previous = 0;

  function restore(values: FormData) {
    if (permissions) permissions.disabled = false;
    for (const field of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      'input[name]:not([type=hidden]):enabled, select[name]',
    )) {
      if (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio')) {
        field.checked = values.getAll(field.name).includes(field.value);
      } else {
        const value = values.get(field.name);
        if (typeof value === 'string') field.value = value;
      }
    }
    syncPublicSettings(form);
    clearRoleRequest(form);
  }
  /** A track's settings: its own, with the shared role when it was set apart before a role was chosen. */
  function settingsOf(index: number): FormData {
    const own = edits.get(index);
    const role = common.get('role');
    if (own !== undefined && !own.has('role') && role !== null) own.set('role', role);
    return own ?? common;
  }
  /** Goes to the first track without a role and asks for it. Returns false when every track has one. */
  function asksForRole(): boolean {
    if (!takesRole(form)) return false;
    save();
    const open = (index: number) => !settingsOf(index).has('role');
    const missing = items.findIndex((_, index) => open(index));
    if (missing < 0) return false;
    if (selected >= 0 && !open(selected)) select(missing);
    step = 1;
    draw();
    askForRole(form);
    return true;
  }
  function save() {
    const current = readSettings();
    if (selected < 0) common = current;
    else if (JSON.stringify([...current]) === JSON.stringify([...common])) edits.delete(selected);
    else edits.set(selected, current);
  }
  function select(index: number) {
    if (index === selected || !form.reportValidity()) return;
    save();
    if (selected >= 0) previous = selected;
    selected = index;
    restore(index < 0 ? common : settingsOf(index));
    draw();
  }
  function resetTrack() {
    edits.delete(selected);
    restore(common);
    draw();
  }
  function move(next: number) {
    if (next === 2 && asksForRole()) return;
    step = next;
    draw();
    panel.querySelector<HTMLElement>('[aria-current="step"]')?.focus();
  }
  /** How many tracks get each visibility, leaving out the ones no track gets. */
  function visibilityCounts() {
    const chosen = items.map((_, index) => settingsOf(index).get('releaseVisibility'));
    return VISIBILITIES.map((value) => ({ value, count: chosen.filter((other) => other === value).length })).filter(
      ({ count }) => count > 0,
    );
  }
  function draw() {
    const individual = selected >= 0;
    // A Team editor's tracks wait for an owner or admin, whatever visibility is chosen.
    const counts = step === 2 && form.hasAttribute('data-publishes') ? visibilityCounts() : [];
    const start =
      counts.length === 0
        ? t.bulkStart(items.length)
        : t.bulkRegister[counts.length === 1 ? counts[0]!.value : 'mixed'](items.length);
    rights.hidden = step !== 1;
    visibility.hidden = terms.hidden = step !== 2;
    renderOwned(
      html`${counts.length > 1 ? html`<p class="mb-2 text-right text-sm" role="status" data-visibility-counts>${counts.map(({ value, count }) => t.visibilityCounts[value](count)).join(' · ')}</p>` : nothing}
        <div class="flex items-center justify-between gap-2">
          ${step === 0 ? html`<button type="reset" class="btn" data-variant="outline">${t.chooseAgain}</button>` : html`<button type="button" class="btn" data-variant="outline" @click=${() => move(step - 1)}>${t.back}</button>`}
          ${step === 2 ? html`<button class="btn" type="submit" data-bulk-start>${uploadIcon(Upload)} ${start}</button>` : html`<button type="button" class="btn" @click=${() => move(step + 1)}>${t.next}</button>`}
        </div>`,
      actions,
    );
    renderOwned(
      html`<div class="grid min-w-0 gap-3 text-sm">
        <div class="grid grid-cols-3 gap-1">
          ${t.steps.map((label, index) => html`<button type="button" aria-current=${index === step ? 'step' : nothing} class="border-b-2 border-transparent pb-2 text-muted-foreground aria-[current=step]:border-primary aria-[current=step]:font-medium aria-[current=step]:text-foreground" @click=${() => move(index)}>${index + 1}. ${label}</button>`)}
        </div>
        ${
          step === 0
            ? html`<div class="grid gap-1">
                  <h3 class="text-base font-semibold">${t.tracksFound(items.length)}</h3>
                  <p class="text-muted-foreground">${t.bulkLead}</p>
                </div>
                <div class="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
                  ${[t.commonSettings, t.individualSettings].map(
                    (label, index) =>
                      html` <button
                        type="button"
                        class="rounded-md px-1 py-2 font-medium aria-pressed:bg-background aria-pressed:shadow-sm"
                        aria-pressed=${String(individual === (index === 1))}
                        @click=${() => select(index ? (individual ? selected : previous) : -1)}
                      >
                        ${label}
                      </button>`,
                  )}
                </div>
                <ol class="max-h-48 overflow-y-auto rounded-md border p-1">
                  ${names.map(
                    (name, index) =>
                      html`<li>
                        <button
                          class="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-left enabled:hover:bg-muted aria-pressed:bg-muted"
                          type="button"
                          ?disabled=${!individual}
                          aria-pressed=${individual ? String(selected === index) : nothing}
                          @click=${() => select(index)}
                        >
                          ${uploadIcon(Folder)}<span class="min-w-0 flex-1 break-all">${name}</span>
                          ${individual && edits.has(index) ? html`<span class="text-xs text-muted-foreground">${t.customized}</span>` : nothing}
                          ${selected === index ? uploadIcon(Check) : nothing}
                        </button>
                      </li>`,
                  )}
                </ol>
                <p class="text-muted-foreground">${individual ? t.individualHint : t.commonHint(items.length)}</p>
                ${skippedArchivesNote(skipped)}`
            : individual
              ? html`<div class="flex flex-wrap items-center justify-between gap-2">
                  <select
                    class="select min-w-0 flex-1"
                    aria-label=${t.track}
                    @change=${(event: Event) => select(Number((event.currentTarget as HTMLSelectElement).value))}
                  >
                    ${names.map((name, index) => html`<option value=${index} .selected=${selected === index}>${name}${edits.has(index) ? ' · ' + t.customized : ''}</option>`)}
                  </select>
                  <button type="button" class="text-xs underline" @click=${resetTrack}>${t.useCommon}</button>
                </div>`
              : html`<p class="text-xs text-muted-foreground">${t.commonHint(items.length)}</p>`
        }
      </div>`,
      panel,
    );
  }
  draw();
  return {
    ready: () => step === 2 && !asksForRole(),
    changed() {
      syncPublicSettings(form);
      if (!roleMissing(form)) clearRoleRequest(form);
      save();
      draw();
    },
    snapshot() {
      save();
      return new Map(
        items.map(({ folder }, index) => {
          const values = selected < 0 ? common : settingsOf(index);
          if (values.get('releaseVisibility') !== 'public') {
            values.delete('publicPackageAllowed');
            values.delete('addOnPolicy');
          }
          return [folder, values];
        }),
      );
    },
  };
}
