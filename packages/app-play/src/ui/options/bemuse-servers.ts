import { recordSourceAddition } from '../../services/source-additions.ts';
// The Options dialog's list of Bemuse music servers, in the Library folder: the registered servers, each with a remove
// button, and a field that adds one. A server added here loads at once; every registered server loads again each time
// the player opens (`LibraryService.autoLoad`).
import { html, render } from 'lit';
import {
  DEFAULT_BEMUSE_SERVER_URLS,
  bemuseServerIndexURL,
  bemuseServerLabel,
  bemuseServerList,
} from '../../bemuse-server.ts';
import { playerText } from '../../player-copy.ts';
import type { LibraryService } from '../../services/library.ts';
import { optionSettingsSync } from '../../option-settings-sync.ts';
import { onSourceListChange, sourceFolderControl, sourceSyncStatus } from './source-sync-status.ts';
import { localized } from '../localized.ts';

/** Bemuse's own server, offered as the field's example. */
const OFFICIAL_BEMUSE_SERVER = 'https://music4.bemuse.ninja/server';

/** Mounts the server list into `root`, which it owns. */
export function mountBemuseServerManager(
  root: HTMLElement,
  {
    library,
    setStatus,
    saveSettings,
  }: {
    library: Pick<LibraryService, 'loadBemuseServers'>;
    setStatus: (text: string) => void;
    /** Publishes the settings, which carry the server list to the player's other browsers. */
    saveSettings: (mode?: { url: string; folderOnly: boolean }) => void;
  },
): void {
  let draft = '';

  const add = (event: Event) => {
    event.preventDefault();
    const indexURL = bemuseServerIndexURL(draft);
    if (indexURL === undefined) {
      setStatus(playerText().shell.invalidBemuseServerURL);
      return;
    }
    draft = '';
    if (bemuseServerList.current().includes(indexURL)) {
      // Listed already: loading it again would list its songs twice.
      update();
      return;
    }
    bemuseServerList.change((servers) => [...servers, indexURL]);
    recordSourceAddition(indexURL, Date.now());
    saveSettings();
    update();
    void library.loadBemuseServers([indexURL]);
  };
  /** Registers the default servers the list lacks (removed, or added to the defaults later) and loads them. */
  const restoreDefaults = () => {
    const listed = bemuseServerList.current();
    const missing = DEFAULT_BEMUSE_SERVER_URLS.filter((url) => !listed.includes(url));
    if (missing.length === 0) return;
    bemuseServerList.change((servers) => [...servers, ...missing]);
    for (const url of missing) recordSourceAddition(url, Date.now());
    saveSettings();
    update();
    void library.loadBemuseServers(missing);
  };
  const remove = (indexURL: string) => {
    bemuseServerList.change((servers) => servers.filter((url) => url !== indexURL));
    recordSourceAddition(indexURL, undefined);
    saveSettings();
    update();
  };

  function update(): void {
    const servers = bemuseServerList.current();
    const folders = new Set(optionSettingsSync.folderOnlySourceURLs);
    render(
      html`
        <section aria-labelledby="bemuse-servers-heading">
          <h3 id="bemuse-servers-heading">${localized('bemuseServers')}</h3>
          <p>${localized('bemuseServersHint')}</p>
          ${sourceSyncStatus()}
          ${servers.length === 0 ? html`<p class="source-list-empty">${localized('noSources')}</p>` : null}
          <ul class="remembered-folder-list library-source-list">
            ${servers.map(
              (indexURL) => html`
                <li>
                  <span title=${indexURL}>${bemuseServerLabel(indexURL)}</span>
                  <button
                    type="button"
                    class="btn"
                    aria-label=${localized(() => playerText().shell.removeBemuseServer(bemuseServerLabel(indexURL)))}
                    @click=${() => remove(indexURL)}
                  >
                    ${localized('removeFolder')}
                  </button>
                  ${sourceFolderControl(indexURL, folders.has(indexURL), saveSettings)}
                </li>
              `,
            )}
          </ul>
          <form class="bemuse-server-form" @submit=${add}>
            <input
              class="input"
              type="url"
              required
              aria-label=${localized('bemuseServerURL')}
              placeholder=${OFFICIAL_BEMUSE_SERVER}
              .value=${draft}
              @input=${(event: Event) => {
                draft = (event.target as HTMLInputElement).value;
              }}
            />
            <button type="submit" class="btn">${localized('addBemuseServer')}</button>
          </form>
          ${
            DEFAULT_BEMUSE_SERVER_URLS.some((url) => !servers.includes(url))
              ? html`<button type="button" class="btn" @click=${restoreDefaults}>
                  ${localized('restoreBemuseServers')}
                </button>`
              : null
          }
        </section>
      `,
      root,
    );
  }

  // The Catalogs field registers a Bemuse server too (`external-sources.ts`). The list lives as long as the dialog.
  onSourceListChange(bemuseServerList, update);
  update();
}
