import { html, render, nothing } from 'lit';
const mounted = new WeakSet<HTMLInputElement>();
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

const DELAY_MS = 200;

/**
 * Suggests releases, Courses and Artists as the author types (`data-suggest-url` names the search).
 * Choosing one puts its ID in the field and shows what was chosen; the field still takes an ID typed by hand.
 */
export function mountSuggest(input: HTMLInputElement): void {
  const url = input.dataset['suggestUrl'];
  const list = document.getElementById(input.dataset['suggestList'] ?? '');
  if (url === undefined || list === null) return;
  if (mounted.has(input)) return;
  mounted.add(input);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest = 0;

  const show = (suggestions: readonly Suggestion[], empty: boolean) => {
    list.hidden = !empty && !suggestions.length;
    render(
      html`${suggestions.map(
        (item) =>
          html`<li>
            <button
              type="button"
              class="hover:bg-muted flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left"
              @click=${() => {
                input.value = item.id;
                input.dispatchEvent(new Event('input', { bubbles: true }));
                clearTimeout(timer);
                latest++;
                list.hidden = false;
                render(
                  html`<li data-chosen class="text-muted-foreground flex items-center gap-2 px-2 py-1.5">
                    ${option(item)}
                  </li>`,
                  list,
                );
                input.focus();
              }}
            >
              <span aria-hidden="true">＋</span>${option(item)}
            </button>
          </li>`,
      )}
      ${empty && !suggestions.length ? html`<li class="text-muted-foreground px-2 py-1.5">${input.dataset.suggestEmpty}</li>` : nothing}`,
      list,
    );
  };
  function option(item: Suggestion) {
    return html`${item.avatarURL ? html`<img class="size-5 rounded-full" src=${item.avatarURL} alt="" />` : nothing}${item.label}`;
  }
  const search = async (text: string) => {
    const request = ++latest;
    try {
      const response = await fetch(`${url}?q=${encodeURIComponent(text)}`, { headers: { accept: 'application/json' } });
      const suggestions = response.ok ? parseSuggestions(await response.json()) : [];
      if (request === latest) show(suggestions, true);
    } catch {
      if (request === latest) show([], false);
    }
  };

  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' && list.querySelector('button')) {
      event.preventDefault();
      list.querySelector('button')?.focus();
    }
    if (event.key === 'Escape') {
      clearTimeout(timer);
      latest++;
      show([], false);
    }
  });
  list.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      show([], false);
      input.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const buttons = [...list.querySelectorAll('button')];
    const next = buttons.indexOf(document.activeElement as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1);
    (buttons[next] ?? input).focus();
  });
  input.addEventListener('input', () => {
    clearTimeout(timer);
    latest++;
    show([], false);
    const text = input.value.trim();
    if (!searchable(text)) {
      return;
    }
    timer = setTimeout(() => void search(text), DELAY_MS);
  });
}
