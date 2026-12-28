import { html, nothing, type TemplateResult } from 'lit';
import { messages } from './messages.ts';
import { renderOwned } from './owned.ts';

/** One suggestion: what the field takes and what the list shows. */
export interface Suggestion {
  id: string;
  label: string;
  avatarURL?: string;
}

/** The suggestions in a response body; anything that is not one is left out. */
export function parseSuggestions(body: unknown): Suggestion[] {
  const items = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((item: unknown) => {
    const { id, label, avatarURL } = (item ?? {}) as { id?: unknown; label?: unknown; avatarURL?: unknown };
    return typeof id === 'string' && typeof label === 'string'
      ? [{ id, label, ...(typeof avatarURL === 'string' ? { avatarURL } : {}) }]
      : [];
  });
}

/** Whether what is typed is worth a search: some text that is not already a Release ID. */
export function searchable(value: string): boolean {
  const text = value.trim();
  return text !== '' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text);
}

/**
 * The option ↓ (`step` 1) or ↑ (-1) moves to from `active` in a list of `count`. -1 is no option, which comes between
 * the last one and the first.
 */
export function nextOption(active: number, step: 1 | -1, count: number): number {
  return ((active + step + count + 2) % (count + 1)) - 1;
}

const DELAY_MS = 200;

/** The mounted fields, each with what writes its state on it again. */
const mounted = new WeakMap<HTMLInputElement, () => void>();
let lastId = 0;

/**
 * Suggests releases, Courses and Artists as the author types (`data-suggest-url` names the search, `data-suggest-list`
 * the element the suggestions show in). Choosing one puts its ID in the field and shows what was chosen; the field
 * still takes an ID typed by hand.
 *
 * The field is a combobox (WAI-ARIA Authoring Practices, list autocomplete with manual selection): focus stays in it
 * while ↑ and ↓ move through the options, Enter takes the current one and Escape closes the list. A press elsewhere
 * leaves the list open, with no option current: it takes room in the page, so closing it would move what is pressed.
 */
export function mountSuggest(input: HTMLInputElement): void {
  const remount = mounted.get(input);
  // An in-place update (client/in-place.ts) takes away the attributes the server did not send.
  if (remount) return remount();
  const root = document.getElementById(input.dataset['suggestList'] ?? '');
  if (input.dataset['suggestUrl'] === undefined || root === null) return;
  const listId = `suggestions-${++lastId}`;
  const text = messages();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest = 0;
  let options: readonly Suggestion[] = [];
  let active = -1;

  const describe = () => {
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', listId);
    input.setAttribute('aria-expanded', String(options.length > 0));
    if (active < 0) input.removeAttribute('aria-activedescendant');
    else input.setAttribute('aria-activedescendant', `${listId}-${active}`);
  };
  /** Draws the options, or `message` in their place. The status stays in the page, so screen readers hear it change. */
  const draw = (message?: TemplateResult | string) => {
    root.toggleAttribute('data-open', options.length > 0 || message !== undefined);
    renderOwned(
      html`<ul role="listbox" id=${listId} aria-label=${text.suggestions} class="grid gap-1" ?hidden=${!options.length}>
          ${options.map(
            (item, index) =>
              html`<li
                role="option"
                id=${`${listId}-${index}`}
                aria-selected=${String(index === active)}
                class="hover:bg-muted aria-selected:bg-muted aria-selected:outline-ring flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 aria-selected:outline-2 aria-selected:-outline-offset-2"
                @mousedown=${(event: MouseEvent) => event.preventDefault()}
                @click=${() => choose(item)}
              >
                <span aria-hidden="true">＋</span>${label(item)}
              </li>`,
          )}
        </ul>
        <p
          role="status"
          class=${message === undefined ? 'sr-only' : 'text-muted-foreground flex items-center gap-2 px-2 py-1.5'}
        >
          ${message ?? (options.length ? text.suggestionCount(options.length) : nothing)}
        </p>`,
      root,
    );
    describe();
  };
  const label = (item: Suggestion) =>
    html`${item.avatarURL ? html`<img class="size-5 rounded-full" src=${item.avatarURL} alt="" />` : nothing}${item.label}`;
  /** Shows `found` in place of what was there, with no option current. */
  const show = (found: readonly Suggestion[], message?: TemplateResult | string) => {
    options = found;
    active = -1;
    draw(message);
  };
  /** Drops the search under way and the one about to start. */
  const cancel = () => {
    clearTimeout(timer);
    latest++;
  };
  const choose = (item: Suggestion) => {
    input.value = item.id;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    cancel();
    show([], label(item));
    input.focus();
  };
  const search = async (query: string) => {
    const request = ++latest;
    try {
      const response = await fetch(`${input.dataset['suggestUrl']}?q=${encodeURIComponent(query)}`, {
        headers: { accept: 'application/json' },
      });
      const found = response.ok ? parseSuggestions(await response.json()) : [];
      if (request === latest) show(found, found.length ? undefined : input.dataset['suggestEmpty']);
    } catch {
      if (request === latest) show([]);
    }
  };

  input.addEventListener('keydown', (event) => {
    // The Enter that ends an IME conversion is not a choice; Safari tells it only by the key code.
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      // Escape closes the list before the dialog around it.
      if (options.length) event.preventDefault();
      cancel();
      show([]);
    } else if (event.key === 'Tab') {
      cancel();
      if (options.length) show([]);
    } else if (!options.length) {
      return;
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      active = nextOption(active, event.key === 'ArrowDown' ? 1 : -1, options.length);
      draw();
      root.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && active >= 0) {
      event.preventDefault();
      choose(options[active]!);
    }
  });
  input.addEventListener('input', () => {
    cancel();
    show([]);
    const query = input.value.trim();
    if (searchable(query)) timer = setTimeout(() => void search(query), DELAY_MS);
  });
  input.addEventListener('blur', () => {
    if (active < 0) return;
    active = -1;
    draw();
  });
  mounted.set(input, describe);
  draw();
}
