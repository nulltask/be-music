import { html, nothing, render } from 'lit';
import { onPlayerLangChange, playerText } from '../player-copy.ts';
import type { RememberedFolder } from '../services/remembered-folder.ts';
import { mountAuxiliaryPanel } from './auxiliary-dock.ts';
import './collapsible-panel.ts';

/**
 * The select screen's offer to read again the saved folders the browser asks permission for: a panel in the auxiliary
 * dock with a button per folder, whose tab names the folder when there is one. Without it, a chart opened by a link shows
 * with the built-in skin and nothing on the screen tells how to get the player's own back.
 */
export function createFolderReconnectPanel(fallback?: HTMLElement) {
  const card = document.createElement('aside');
  card.id = 'folder-reconnect';
  card.hidden = true;
  mountAuxiliaryPanel(card, 'folder-reconnect', fallback);
  let folders: readonly RememberedFolder[] = [];
  let reconnect: (folder: RememberedFolder) => void = () => {};
  let expanded = false;
  function update(): void {
    const t = playerText().shell;
    const heading = folders.length === 1 ? t.reconnectFolder(folders[0]!.name) : t.reconnectHeading;
    card.hidden = folders.length === 0;
    card.setAttribute('aria-label', heading);
    render(
      folders.length === 0
        ? nothing
        : html`<be-music-collapsible-panel
            position="dock"
            .heading=${heading}
            .open=${expanded}
            @panel-toggle=${(event: CustomEvent<{ open: boolean }>) => {
              expanded = event.detail.open;
            }}
          >
            <p>${t.reconnectLead}</p>
            ${folders.map(
              (folder) =>
                html`<button type="button" class="btn" @click=${() => reconnect(folder)}>
                  ${t.reconnectFolder(folder.name)}
                </button>`,
            )}
          </be-music-collapsible-panel>`,
      card,
    );
  }
  onPlayerLangChange(update);
  return {
    /** Offers `next`, or takes the panel down when there is none. */
    show(next: readonly RememberedFolder[], onReconnect: (folder: RememberedFolder) => void): void {
      folders = [...next];
      reconnect = onReconnect;
      update();
    },
  };
}
