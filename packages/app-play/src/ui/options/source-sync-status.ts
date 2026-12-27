import { html, nothing } from 'lit';
import { AsyncDirective } from 'lit/async-directive.js';
import { directive } from 'lit/directive.js';
import { optionSettingsSync } from '../../option-settings-sync.ts';
import { playerText } from '../../player-copy.ts';
import type { StoredList } from '../../services/stored-list.ts';
import { localized } from '../localized.ts';

function notice(pending: boolean) {
  return pending ? html`<p role="status">${localized('librarySourcesPending')}</p>` : nothing;
}

// Update just the notice so a completed retry never replaces a focused URL field.
class SourceSyncStatus extends AsyncDirective {
  private unsubscribe?: () => void;

  override render() {
    if (this.isConnected)
      this.unsubscribe ??= optionSettingsSync.onSourceSyncChange((pending) => this.setValue(notice(pending)));
    return notice(optionSettingsSync.sourcesPending);
  }

  protected override disconnected() {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }

  protected override reconnected() {
    this.setValue(this.render());
  }
}

export const sourceSyncStatus = directive(SourceSyncStatus);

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
