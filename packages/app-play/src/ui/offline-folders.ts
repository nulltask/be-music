import { html, nothing } from 'lit';
import type { BrowserDroppedFile } from '@be-music/player-browser/collection';
import { playerLang } from '../player-copy.ts';
import { pickRememberedFolder } from '../services/remembered-folder.ts';
import {
  saveOfflineFolder,
  openOfflineFolder,
  offlineFolders,
  deleteOfflineFolder,
  type OfflineFolder,
} from '../services/offline-folder.ts';
import { localized } from './localized.ts';

const copy = {
  en: {
    title: 'Offline copies on this device',
    explain:
      'Choose a local chart folder. This copies every file in it, including subfolders, to this browser profile. Anyone using this profile can open copies. The browser may remove them to free space.',
    choose: 'Choose a folder to copy',
    list: 'List copies',
    open: 'Verify and open',
    remove: 'Delete copy',
    save: 'Copy all files',
    cancel: 'Cancel',
    empty: 'No copies saved.',
    done: 'Saved and verified.',
    opened: 'Verified and opened.',
    deleted: 'Copy deleted. Reload to remove any charts already open.',
    permission: 'Folder access was denied. Choose the folder again and allow access.',
    missing: 'A file or folder is missing. Check the original folder and make a new copy.',
    invalid: 'Incomplete copy. Copy the original folder again.',
    failed: 'Could not read or save this folder. Check the chart files and folder permissions, then try again.',
    unsupportedName: 'Rename files or folders containing a line break or backslash before copying.',
    quota: 'Not enough browser storage. Free space and try again.',
    confirm: 'Delete this copy? The original folder stays on your device.',
    files: 'files',
  },
  ja: {
    title: 'この端末のオフライン用コピー',
    explain:
      'ローカルの譜面フォルダを選ぶと、サブフォルダを含むすべてのファイルをこのブラウザにコピーします。同じブラウザプロファイルを使う人は誰でも開けます。空き容量が不足するとブラウザがコピーを削除することがあります。',
    choose: 'コピーするフォルダを選択',
    list: 'コピーの一覧を表示',
    open: '検証して開く',
    remove: 'コピーを削除',
    save: 'すべてのファイルをコピー',
    cancel: 'キャンセル',
    empty: '保存したコピーはありません。',
    done: '保存して内容を確認しました。',
    opened: '内容を確認して開きました。',
    deleted: 'コピーを削除しました。開いている譜面は再読み込みすると一覧から消えます。',
    permission: 'フォルダにアクセスできません。フォルダを選び直してアクセスを許可してください。',
    missing: 'ファイルまたはフォルダが見つかりません。元のフォルダを確認してコピーし直してください。',
    invalid: 'コピーが不完全です。元のフォルダからもう一度コピーしてください。',
    failed: '読み込みまたは保存ができませんでした。譜面ファイルとフォルダのアクセス権を確認してください。',
    unsupportedName:
      '名前に改行やバックスラッシュが含まれるファイルやフォルダがあります。名前を変更してからコピーしてください。',
    quota: '保存容量が不足しています。空き容量を増やしてから再試行してください。',
    confirm: 'コピーを削除しますか？ 元のフォルダは端末に残ります。',
    files: 'ファイル',
  },
};
type Message = keyof typeof copy.en;
const label = (key: Message) => localized(() => copy[playerLang() === 'ja' ? 'ja' : 'en'][key]);

export class OfflineFolders {
  private items?: OfflineFolder[];
  private source?: FileSystemDirectoryHandle;
  private removing?: OfflineFolder;
  private job?: AbortController;
  private message?: Message;
  private progress = '';
  private cancellable = false;
  private readonly update: () => void;
  private readonly open: (files: BrowserDroppedFile[]) => Promise<void>;
  public constructor(update: () => void, open: (files: BrowserDroppedFile[]) => Promise<void>) {
    this.update = update;
    this.open = open;
  }
  private async run(action: 'list' | 'choose' | 'open' | 'save' | 'delete', item?: OfflineFolder) {
    if (this.job) return;
    const job = new AbortController();
    this.job = job;
    this.cancellable = action === 'save' || action === 'open';
    this.message = undefined;
    this.progress = '';
    let lastUpdate = -Infinity;
    const progress = (done: number, total: number) => {
      const now = performance.now();
      if (done < total && now - lastUpdate < 100) return;
      lastUpdate = now;
      this.progress = done + ' / ' + total;
      this.update();
    };
    try {
      this.update();
      if (action === 'choose') {
        this.source = await pickRememberedFolder();
        return;
      }
      if (action === 'save' && this.source) {
        await saveOfflineFolder(this.source, job.signal, progress);
        this.message = 'done';
      } else if (action === 'open' && item) {
        const files = await openOfflineFolder(item.id, job.signal, progress);
        job.signal.throwIfAborted();
        this.cancellable = false;
        this.update();
        await this.open(files);
        this.message = 'opened';
      } else if (action === 'delete' && item) {
        await deleteOfflineFolder(item.id);
        this.message = 'deleted';
      }
      this.cancellable = false;
      this.update();
      this.items = await offlineFolders();
    } catch (error) {
      const name = (error as Error).name;
      if (job.signal.aborted || name === 'AbortError') return;
      if (name === 'NotAllowedError' || name === 'SecurityError') this.message = 'permission';
      else if (name === 'NotFoundError') {
        this.message = 'missing';
        // A browser can evict the whole directory or just one file after the list was drawn.
        if (item && (action === 'delete' || (action === 'open' && this.cancellable))) {
          this.cancellable = false;
          const remaining = await offlineFolders().catch(() => undefined);
          if (remaining)
            this.items = remaining.map((copy) => (copy.id === item.id ? { ...copy, incomplete: true } : copy));
        }
      } else if (name === 'InvalidCharacterError') this.message = 'unsupportedName';
      else if (name === 'QuotaExceededError') this.message = 'quota';
      else this.message = action === 'open' ? 'invalid' : 'failed';
    } finally {
      if (action !== 'choose') this.source = undefined;
      this.removing = undefined;
      this.job = undefined;
      this.update();
    }
  }
  public view() {
    if (!globalThis.navigator?.storage?.getDirectory) return nothing;
    const button = (key: Message, click: () => void) =>
      html`<button type="button" class="btn" @click=${click}>${label(key)}</button>`;
    const cancel = button('cancel', () => {
      this.job?.abort();
      this.source = undefined;
      this.removing = undefined;
      this.update();
    });
    const pending = this.source || this.removing;
    return html`<section class="grid gap-3">
      <h3>${label('title')}</h3>
      <p>${label('explain')}</p>
      <p role="status">${this.job ? this.progress : this.message ? label(this.message) : nothing}</p>
      ${
        this.job
          ? this.cancellable
            ? cancel
            : nothing
          : pending
            ? html`<p>${pending.name} ${this.removing ? label('confirm') : nothing}</p>
                <div>
                  ${this.removing ? button('remove', () => void this.run('delete', this.removing)) : button('save', () => void this.run('save'))}
                  ${cancel}
                </div>`
            : html`<div>
                  ${'showDirectoryPicker' in window ? button('choose', () => void this.run('choose')) : nothing}
                  ${button('list', () => void this.run('list'))}
                </div>
                ${this.items?.length === 0 ? label('empty') : nothing}
                <ul class="remembered-folder-list">
                  ${this.items?.map(
                    (item) =>
                      html`<li>
                        <span
                          >${item.name} · ${item.count} ${label('files')} · ${(item.bytes / 1048576).toFixed(1)}
                          MiB</span
                        >
                        ${item.incomplete ? label('invalid') : button('open', () => void this.run('open', item))}
                        ${button('remove', () => {
                          this.removing = item;
                          this.update();
                        })}
                      </li>`,
                  )}
                </ul>`
      }
    </section>`;
  }
}
