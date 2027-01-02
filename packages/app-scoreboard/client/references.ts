import { LitElement, html, css } from 'lit';
import { confirmAction } from './confirm-dialog.ts';
import type { ReferenceScore } from './reference-data.ts';

const labels = {
  en: {
    choose: 'Choose file',
    remove: 'Delete local records',
    confirm: 'Delete all reference scores from this browser?',
    cancel: 'Cancel',
    clear: 'Delete',
    error: 'Could not read the records. Check browser storage and use an LR2 or beatoraja score database up to 64 MiB.',
    busy: 'Reading…',
    records: 'Reference scores',
    search: 'Filter by MD5 or SHA-256',
    previous: 'Previous',
    next: 'Next',
  },
  ja: {
    choose: 'ファイルを選択',
    remove: 'このブラウザの参考記録を削除',
    confirm: 'このブラウザからすべての参考記録を削除しますか？',
    cancel: 'キャンセル',
    clear: '削除',
    error:
      '読み込めませんでした。ブラウザの保存設定とファイルを確認してください。LR2 または beatoraja の 64 MiB 以下のスコアデータベースが対象です。',
    busy: '読み込み中…',
    records: '参考記録',
    search: 'MD5 または SHA-256 で絞り込み',
    previous: '前へ',
    next: '次へ',
  },
};

function records(hashes: string[], write?: ReferenceScore[] | 'clear'): Promise<ReferenceScore[]> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('be-music.reference-scores', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('scores', { keyPath: 'hash' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('scores', write ? 'readwrite' : 'readonly');
      const store = tx.objectStore('scores');
      const rows: ReferenceScore[] = [];
      tx.oncomplete = () => {
        db.close();
        resolve(rows);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
      if (write) {
        if (write === 'clear') store.clear();
        else for (const row of write) store.put(row);
      }
      if (hashes.length) {
        for (const hash of hashes) {
          const read = store.get(hash);
          read.onsuccess = () => {
            if (read.result) rows.push(read.result as ReferenceScore);
          };
        }
      } else {
        const all = store.getAll();
        all.onsuccess = () => {
          for (const row of all.result) rows.push(row as ReferenceScore);
        };
      }
    };
  });
}

class ReferenceScores extends LitElement {
  static override styles = css`
    :host {
      display: block;
    }
    section {
      display: grid;
      gap: 0.75rem;
      font-size: 0.9rem;
    }
    label,
    button,
    input {
      border: 1px solid currentColor;
      border-radius: 0.45rem;
      padding: 0.45rem 0.65rem;
      color: inherit;
      background: transparent;
      max-width: 100%;
      box-sizing: border-box;
    }
    label {
      position: relative;
      justify-self: start;
      font-weight: 500;
    }
    label:focus-within {
      outline: 2px solid currentColor;
      outline-offset: 2px;
    }
    input[type='file'] {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      opacity: 0;
    }
    [role='status'] {
      margin: 0;
    }
    [role='status']:empty {
      display: none;
    }
    button,
    input[type='file'] {
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.5;
    }
    ul {
      padding: 0;
      margin: 0;
    }
    li,
    nav {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      justify-content: space-between;
      padding: 0.4rem 0;
    }
    code {
      overflow-wrap: anywhere;
      min-width: 0;
    }
    strong {
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
  `;
  private rows: ReferenceScore[] = [];
  private query = '';
  private page = 0;
  private busy = false;
  private error = false;
  private get t() {
    return document.documentElement.lang === 'ja' ? labels.ja : labels.en;
  }
  override connectedCallback() {
    super.connectedCallback();
    const hashes = this.getAttribute('hashes');
    if (hashes === '') return;
    void this.load(hashes?.split(',') ?? []);
  }
  private async load(hashes: string[], write?: ReferenceScore[] | 'clear') {
    try {
      this.rows = await records(hashes, write);
      this.page = 0;
      this.error = false;
    } catch {
      this.error = true;
    }
    this.requestUpdate();
  }
  private async read(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    this.busy = true;
    this.error = false;
    this.requestUpdate();
    try {
      if (file.size > 64 * 1024 * 1024) throw new Error('size');
      const worker = new Worker(this.getAttribute('reader')!);
      try {
        const rows = await new Promise<ReferenceScore[]>((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('timeout')), 30000);
          worker.onmessage = (message: MessageEvent<ReferenceScore[] | null>) => {
            clearTimeout(timeout);
            if (message.data) resolve(message.data);
            else reject(new Error('database'));
          };
          worker.onerror = () => {
            clearTimeout(timeout);
            reject(new Error('worker'));
          };
          worker.postMessage(file);
        });
        this.query = '';
        await this.load([], rows);
      } finally {
        worker.terminate();
      }
    } catch {
      this.error = true;
    } finally {
      this.busy = false;
      this.requestUpdate();
    }
  }
  protected override render() {
    const chart = this.hasAttribute('hashes');
    if (chart && !this.rows.length) return null;
    const t = this.t;
    const filtered = this.rows.filter((row) => row.hash.includes(this.query));
    const start = this.page * 25;
    return html`<section>
      ${
        chart
          ? null
          : html`<label
                >${t.choose} <input type="file" ?disabled=${this.busy} @change=${(event: Event) => this.read(event)}
              /></label>
              <p role="status">${this.busy ? t.busy : this.error ? t.error : ''}</p>
              <input
                type="search"
                aria-label=${t.search}
                placeholder=${t.search}
                .value=${this.query}
                @input=${(e: Event) => {
                  this.query = (e.target as HTMLInputElement).value.trim().toLowerCase();
                  this.page = 0;
                  this.requestUpdate();
                }}
              />`
      }
      <strong>${t.records} · ${filtered.length}</strong>
      <ul>
        ${filtered.slice(start, start + 25).map((row) => html`<li><span>${row.source}</span><code>${row.hash}</code><strong>${row.exScore} EX</strong></li>`)}
      </ul>
      ${
        filtered.length > 25
          ? html`<nav>
              <button
                ?disabled=${!this.page}
                @click=${() => {
                  this.page--;
                  this.requestUpdate();
                }}
              >
                ${t.previous}</button
              >${this.page + 1} / ${Math.ceil(filtered.length / 25)}<button
                ?disabled=${start + 25 >= filtered.length}
                @click=${() => {
                  this.page++;
                  this.requestUpdate();
                }}
              >
                ${t.next}
              </button>
            </nav>`
          : null
      }
      ${
        !chart && this.rows.length
          ? html`<button
              ?disabled=${this.busy}
              @click=${async () => {
                const confirmed = await confirmAction({ title: t.confirm, cancel: t.cancel, confirm: t.clear });
                if (confirmed) void this.load([], 'clear');
              }}
            >
              ${t.remove}
            </button>`
          : null
      }
    </section>`;
  }
}
if (!customElements.get('be-music-references')) customElements.define('be-music-references', ReferenceScores);
