/** One suggested Release: what the field takes and what the list shows. */
export interface Suggestion {
  id: string;
  label: string;
}

/** The suggestions in a response body; anything that is not one is left out. */
export function parseSuggestions(body: unknown): Suggestion[] {
  const items = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((item: unknown) => {
    const { id, label } = (item ?? {}) as { id?: unknown; label?: unknown };
    return typeof id === 'string' && typeof label === 'string' ? [{ id, label }] : [];
  });
}

/** Whether what is typed is worth a search: some text that is not already a Release ID. */
export function searchable(value: string): boolean {
  const text = value.trim();
  return text !== '' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text);
}

const DELAY_MS = 200;

/**
 * Suggests Releases under a field as the author types a title or an artist (`data-suggest-url` names the search).
 * Choosing one puts its ID in the field and shows what was chosen; the field still takes an ID typed by hand.
 */
export function mountSuggest(input: HTMLInputElement): void {
  const url = input.dataset['suggestUrl'];
  const list = document.getElementById(input.dataset['suggestList'] ?? '');
  if (url === undefined || list === null) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest = 0;

  const show = (suggestions: readonly Suggestion[], empty: boolean) => {
    list.replaceChildren(
      ...suggestions.map((suggestion) => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'hover:bg-muted w-full rounded-md px-2 py-1.5 text-left';
        button.textContent = suggestion.label;
        button.addEventListener('click', () => {
          input.value = suggestion.id;
          const chosen = document.createElement('li');
          chosen.className = 'text-muted-foreground px-2 py-1.5';
          chosen.textContent = suggestion.label;
          list.replaceChildren(chosen);
        });
        item.append(button);
        return item;
      }),
    );
    if (empty && suggestions.length === 0) {
      const none = document.createElement('li');
      none.className = 'text-muted-foreground px-2 py-1.5';
      none.textContent = input.dataset['suggestEmpty'] ?? '';
      list.append(none);
    }
    list.hidden = list.childElementCount === 0;
  };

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

  input.addEventListener('input', () => {
    clearTimeout(timer);
    const text = input.value.trim();
    if (!searchable(text)) {
      latest += 1;
      show([], false);
      return;
    }
    timer = setTimeout(() => void search(text), DELAY_MS);
  });
}
