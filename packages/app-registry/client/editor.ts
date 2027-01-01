import { startReorder } from './reorder.ts';
import { html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { GripVertical, Plus, Trash2, ArrowUp, ArrowDown, List, ClipboardPaste } from 'lucide-static';
import { parseStageLines, parseTrophyLines } from '../src/courses/form.ts';
import { renderOwned } from './owned.ts';
import { mountSuggest } from './suggest.ts';

export function readRows(kind: string, value: string): string[][] {
  if (kind === 'courseIds')
    return value
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => [id]);
  return value
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      if (kind === 'entries') return line.split('\t');
      if (kind === 'stages') {
        const stage = parseStageLines(line)[0];
        return stage ? [stage.md5 ?? '', stage.sha256 ?? '', stage.title ?? ''] : [line, '', ''];
      }
      if (kind === 'trophies') {
        const trophy = parseTrophyLines(line)[0];
        return trophy ? [trophy.name, String(trophy.missRate), String(trophy.scoreRate)] : [line, '', ''];
      }
      return [line.trim()];
    });
}

export function writeRows(kind: string, rows: string[][]) {
  return rows
    .filter((row) => row.some((cell) => cell.trim()))
    .map((row) =>
      row
        .map((cell) => cell.replaceAll('\t', ' ').trim())
        .filter((cell) => kind === 'entries' || cell)
        .join(kind === 'entries' ? '\t' : ' '),
    )
    .join('\n');
}

const editorIcon = (svg: string) =>
  html`<span aria-hidden="true" class="inline-flex [&>svg]:size-4">${unsafeHTML(svg)}</span>`;

/** A larger table opens as text, which spares the page thousands of fields. */
const MAX_FIELD_ROWS = 100;
/** What brings each mounted editor in line with its field again. */
const mounted = new WeakMap<HTMLElement, () => void>();

/**
 * Mounts the row editor of a server field, which stays the form value and the bulk editor, also without scripts. Call
 * it again after an in-place update: the update shows the field the editor hides, and gives it the server's value when
 * that changed, so a mounted editor hides it again and takes the value over.
 */
export function mountEditor(root: HTMLElement): void {
  const update = mounted.get(root);
  if (update !== undefined) {
    update();
    return;
  }
  const fallback = root.nextElementSibling;
  const field = fallback?.querySelector('textarea');
  const kind = root.dataset.editor!;
  if (!(fallback instanceof HTMLLabelElement) || !field) return;
  const ja = document.documentElement.lang === 'ja';
  const title = kind === 'links' ? (ja ? 'リンク' : 'Links') : root.dataset.title;
  const track = ja ? 'リリース（曲名・アーティスト名・ID）' : 'Release (title, artist or ID)';
  const columns: Record<string, string[]> = {
    links: ['HTTPS URL'],
    courseIds: [ja ? 'コース名・ID' : 'Course name or ID'],
    stages: ['MD5', 'SHA-256', ja ? 'タイトル' : 'Title'],
    trophies: ja
      ? ['名前', 'ミス率の上限 (%)', 'スコア率の下限 (%)']
      : ['Name', 'Maximum miss rate (%)', 'Minimum score rate (%)'],
    entries: ja
      ? ['レベル', 'MD5', 'SHA-256', 'タイトル', 'アーティスト', 'URL', '差分 URL', 'コメント', track]
      : ['Level', 'MD5', 'SHA-256', 'Title', 'Artist', 'URL', 'Add-on URL', 'Comment', track],
  };
  const labels = columns[kind]!;
  let rows: string[][] = [];
  /** The field's value that `rows` stands for. */
  let shown = '';
  const read = () => {
    shown = field.value;
    rows = readRows(kind, shown);
  };
  read();
  let bulk = rows.length > MAX_FIELD_ROWS;
  const sync = () => {
    field.value = writeRows(kind, rows);
    shown = field.value;
  };
  const change = (index: number, offset: number) => {
    const [row] = rows.splice(index, 1);
    if (offset) rows.splice(index + offset, 0, row!);
    sync();
    draw();
  };
  const isLinks = kind === 'links';
  const max = Number(root.dataset.max ?? Infinity);
  const modeButton = () =>
    html`<button
      type="button"
      class="btn"
      data-size="sm"
      data-variant="ghost"
      @click=${() => {
        if (bulk) read();
        bulk = !bulk;
        draw();
      }}
    >
      ${editorIcon(bulk ? List : ClipboardPaste)}${bulk ? (ja ? '項目別に編集' : 'Edit fields') : ja ? '一括入力' : 'Bulk edit'}
    </button>`;
  const draw = () => {
    fallback.hidden = !bulk;
    renderOwned(
      html`<fieldset class="grid min-w-0 gap-2 text-sm">
        <legend class="sr-only">${title}</legend>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="font-medium"
            >${title}${bulk || (isLinks && rows.length === 0) ? nothing : html` · ${rows.length}`}</span
          >
          ${isLinks && !bulk ? nothing : modeButton()}
        </div>
        ${
          bulk
            ? nothing
            : html` ${root.dataset.lead ? html`<p class="text-muted-foreground">${root.dataset.lead}</p>` : nothing}
                ${kind === 'stages' ? html`<p class="text-muted-foreground">${ja ? 'MD5 と SHA-256 のどちらかを入力してください。' : 'Enter MD5, SHA-256 or both.'}</p>` : nothing}
                ${repeat(
                  rows,
                  (row) => row,
                  (row, i) =>
                    html`<div data-editor-row class="grid min-w-0 gap-2 rounded-md border p-3">
                      <div class="flex items-center gap-1">
                        ${
                          rows.length < 2
                            ? nothing
                            : html`<span
                                data-drag-handle
                                class="text-muted-foreground hover:bg-muted inline-flex size-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-md select-none active:cursor-grabbing"
                                title=${ja ? 'ドラッグして並べ替え' : 'Drag to reorder'}
                                @pointerdown=${(event: PointerEvent) => startReorder(event, event.currentTarget as HTMLElement, [...root.querySelectorAll<HTMLElement>('[data-editor-row]')], i, (to) => change(i, to - i))}
                                >${editorIcon(GripVertical)}</span
                              >`
                        }
                        <span class="text-muted-foreground mr-auto">#${i + 1}</span> ${[-1, 1, 0].map((offset, j) => {
                          const label = (ja ? ['上へ', '下へ', '削除'] : ['Move up', 'Move down', 'Remove'])[j]!;
                          return html`<button
                            type="button"
                            class="btn"
                            data-size="sm"
                            data-variant="ghost"
                            aria-label=${label + ' ' + (i + 1)}
                            data-tooltip=${label}
                            ?disabled=${offset !== 0 && !rows[i + offset]}
                            @click=${() => change(i, offset)}
                          >
                            ${editorIcon([ArrowUp, ArrowDown, Trash2][j]!)}
                          </button>`;
                        })}
                      </div>
                      <div class=${labels.length === 1 ? 'grid gap-2' : 'grid gap-2 sm:grid-cols-3'}>
                        ${labels.map((label, j) => {
                          const rate = kind === 'trophies' && j > 0;
                          const url = kind === 'links' || (kind === 'entries' && (j === 5 || j === 6));
                          const search =
                            kind === 'courseIds' ? 'course' : kind === 'entries' && j === 8 ? 'release' : undefined;
                          const length = label === 'MD5' ? 32 : label === 'SHA-256' ? 64 : 0;
                          const id = kind + '-options-' + i;
                          return html`<div class="grid min-w-0 content-start gap-1">
                            <label class="grid min-w-0 gap-1"
                              >${label}
                              <input
                                class="input min-w-0"
                                .value=${row[j] ?? ''}
                                autocomplete="off"
                                type=${rate ? 'number' : url ? 'url' : 'text'}
                                min=${rate ? '0' : nothing}
                                max=${rate ? '100' : nothing}
                                step=${rate ? 'any' : nothing}
                                pattern=${length ? '[a-fA-F0-9]{' + length + '}' : url ? 'https://.+' : search ? '[a-fA-F0-9\\-]{36}' : nothing}
                                ?required=${kind === 'trophies' || (kind === 'entries' && j < 2) || (kind === 'stages' && j === 0 && !row[1])}
                                data-suggest-url=${search ? root.dataset.base + '/' + search + '-suggestions' : nothing}
                                data-suggest-list=${search ? id : nothing}
                                data-suggest-empty=${ja ? '候補がありません。' : 'No matches.'}
                                @input=${(e: Event) => {
                                  row[j] = (e.target as HTMLInputElement).value;
                                  sync();
                                  if (kind === 'stages' && j === 1) draw();
                                }}
                            /></label>
                            ${search ? html`<div class="not-data-open:sr-only text-sm" id=${id}></div>` : nothing}
                          </div>`;
                        })}
                      </div>
                    </div>`,
                )}
                <div class="flex flex-wrap items-center gap-2">
                  <button
                    class="btn w-fit"
                    data-variant="outline"
                    data-size="sm"
                    type="button"
                    ?disabled=${rows.length >= max}
                    aria-describedby=${rows.length >= max ? kind + '-full' : nothing}
                    @click=${() => {
                      rows.push(labels.map(() => ''));
                      draw();
                      const fields = root.querySelectorAll('input');
                      fields[fields.length - labels.length]?.focus();
                    }}
                  >
                    ${editorIcon(Plus)}${root.dataset.add ?? (ja ? '追加' : 'Add')}</button
                  >${isLinks ? modeButton() : nothing}
                </div>
                ${rows.length >= max ? html`<p class="text-muted-foreground" id=${kind + '-full'}>${root.dataset.full}</p>` : nothing}`
        }
      </fieldset>`,
      root,
    );
    for (const input of root.querySelectorAll<HTMLInputElement>('input[data-suggest-url]')) mountSuggest(input);
  };
  draw();
  mounted.set(root, () => {
    if (field.value !== shown) {
      read();
      bulk ||= rows.length > MAX_FIELD_ROWS;
    }
    draw();
  });
}
