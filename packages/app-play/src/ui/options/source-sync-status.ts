import { html, nothing } from 'lit';
import { AsyncDirective } from 'lit/async-directive.js';
import { directive } from 'lit/directive.js';
import { optionSettingsSync } from '../../option-settings-sync.ts';
import { playerText } from '../../player-copy.ts';
import type { StoredList } from '../../services/stored-list.ts';
import { localized } from '../localized.ts';

// Update just the notice so a completed retry never replaces a focused URL field.
abstract class SyncNotice extends AsyncDirective {
  private unsubscribe?: () => void;

  /** The notice for the sync as it stands. */
  protected abstract notice(sourcesPending: boolean): unknown;

  override render() {
    if (this.isConnected)
      this.unsubscribe ??= optionSettingsSync.onSourceSyncChange((pending) => this.setValue(this.notice(pending)));
    return this.notice(optionSettingsSync.sourcesPending);
  }

  protected override disconnected() {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }

  protected override reconnected() {
    this.setValue(this.render());
  }
}

class SourceSyncStatus extends SyncNotice {
  protected override notice(sourcesPending: boolean) {
    return sourcesPending ? html`<p role="status">${localized('librarySourcesPending')}</p>` : nothing;
  }
}

/** Says that the library's sources changed here have not reached the account yet. */
export const sourceSyncStatus = directive(SourceSyncStatus);

class SettingsSizeNotice extends SyncNotice {
  protected override notice() {
    return optionSettingsSync.tooLarge
      ? html`<p role="alert" class="text-destructive rounded-md border border-current p-3 text-sm">
          ${localized('settingsTooLarge')}
        </p>`
      : nothing;
  }
}

/** Says that the server takes no more of the player's settings, and what to do about it. */
export const settingsSizeNotice = directive(SettingsSizeNotice);

/** Calls `redraw` when `list` changes: in this page, in another tab, or by what the account's other browsers stored. */
export function onSourceListChange<T>(list: StoredList<T>, redraw: () => void): void {
  list.subscribe(redraw);
  optionSettingsSync.onSourceSyncChange(redraw);
}

export function sourceFolderControl(
  url: string,
  folderOnly: boolean,
  save: (mode: { url: string; folderOnly: boolean }) => void,
) {
  return html`<label class="source-folder-control"
    ><input
      type="checkbox"
      class="checkbox"
      .checked=${folderOnly}
      aria-label=${localized(() => playerText().shell.sourceFolderOnly + ' ' + url)}
      @change=${(event: Event) => save({ url, folderOnly: (event.currentTarget as HTMLInputElement).checked })}
    />
    ${localized('sourceFolderOnly')}</label
  >`;
}
