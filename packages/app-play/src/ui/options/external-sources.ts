// The Options dialog's list of external sources, in the Library folder (docs/registry-spec.md §3.5): catalogs and
// release manifests from other sites, each with a remove button, and a field that adds one. The field reads the URL
// once to tell what it is. A Registry URL opens the follow dialog, and a Bemuse server joins the Bemuse servers.
import { html, render } from 'lit';
import { bemuseServerLabel, readStoredBemuseServerURLs, storeBemuseServerURLs } from '../../bemuse-server.ts';
import { playerText } from '../../player-copy.ts';
import { registryOrigin } from '../../service-links.ts';
import {
  MAX_EXTERNAL_SOURCES,
  checkExternalURL,
  detectExternalSource,
  readStoredExternalSources,
  registryRequestOf,
  storeExternalSources,
} from '../../services/external-sources.ts';
import type { LibraryService } from '../../services/library.ts';
import type { LibraryAddRequest } from '../../services/registry-library.ts';
import { localized } from '../localized.ts';

/** Mounts the list into `root`, which it owns. */
export function mountExternalSourceManager(
  root: HTMLElement,
  {
    library,
    setStatus,
    saveSettings,
    openLibraryAdd,
  }: {
    library: Pick<LibraryService, 'loadBemuseServers' | 'refreshRegistryLibrary'>;
    setStatus: (text: string) => void;
    /** Publishes the settings, which carry the list to the player's other browsers. */
    saveSettings: () => void;
    openLibraryAdd: (request: LibraryAddRequest) => void;
  },
): void {
  let sources = readStoredExternalSources();
  let draft = '';
  let busy = false;
  /** The last outcome, shown under the field: the dialog has no status row of its own. */
  let message: { text: string; error: boolean } | undefined;
  const say = (text: string, error = false) => {
    message = { text, error };
    setStatus(text);
  };

  const add = async (event: Event) => {
    event.preventDefault();
    const text = () => playerText().shell;
    const checked = checkExternalURL(draft);
    if (!checked.ok) {
      say(text().externalURLProblems[checked.problem], true);
      update();
      return;
    }
    const request = registryRequestOf(checked.url, registryOrigin(location.hostname));
    if (request !== undefined) {
      draft = '';
      message = undefined;
      update();
      openLibraryAdd(request);
      return;
    }
    if (sources.some((source) => source.url === checked.url)) {
      draft = '';
      update();
      return;
    }
    if (sources.length >= MAX_EXTERNAL_SOURCES) {
      say(text().externalSourceFull(MAX_EXTERNAL_SOURCES), true);
      update();
      return;
    }
    busy = true;
    update();
    try {
      const detected = await detectExternalSource(checked.url);
      if (detected.kind === 'unknown') {
        say(text().externalSourceUnknown, true);
        return;
      }
      draft = '';
      if (detected.kind === 'bemuse') {
        const servers = readStoredBemuseServerURLs();
        if (!servers.includes(detected.indexURL)) {
          storeBemuseServerURLs([...servers, detected.indexURL]);
          saveSettings();
          void library.loadBemuseServers([detected.indexURL]);
        }
        say(text().externalSourceAdded(bemuseServerLabel(detected.indexURL)));
        return;
      }
      sources = storeExternalSources([...sources, { url: detected.url, kind: detected.kind }]);
      saveSettings();
      say(text().externalSourceAdded(detected.name));
      void library.refreshRegistryLibrary();
    } catch (error) {
      say(text().externalSourceUnreadable(error instanceof Error ? error.message : String(error)), true);
    } finally {
      busy = false;
      update();
    }
  };
  // A removed source's releases stay listed until the player opens again, as a removed Bemuse server's songs do.
  const remove = (url: string) => {
    sources = storeExternalSources(sources.filter((source) => source.url !== url));
    saveSettings();
    update();
  };

  function update(): void {
    render(
      html`
        <section aria-labelledby="external-sources-heading">
          <h3 id="external-sources-heading">${localized('externalSources')}</h3>
          <p>${localized('externalSourcesHint')}</p>
          <ul class="remembered-folder-list">
            ${sources.map(
              (source) => html`
                <li>
                  <span title=${source.url}
                    >${localized(() => playerText().shell.externalSourceKinds[source.kind])}: ${source.url}</span
                  >
                  <button
                    type="button"
                    class="btn"
                    aria-label=${localized(() => playerText().shell.removeExternalSource(source.url))}
                    @click=${() => remove(source.url)}
                  >
                    ${localized('removeFolder')}
                  </button>
                </li>
              `,
            )}
          </ul>
          <form class="bemuse-server-form" @submit=${(event: Event) => void add(event)}>
            <input
              class="input"
              type="url"
              required
              aria-label=${localized('externalSourceURL')}
              placeholder="https://"
              .value=${draft}
              ?disabled=${busy}
              @input=${(event: Event) => {
                draft = (event.target as HTMLInputElement).value;
              }}
            />
            <button type="submit" class="btn" ?disabled=${busy}>${localized('addExternalSource')}</button>
          </form>
          ${
            message === undefined
              ? null
              : html`<p role=${message.error ? 'alert' : 'status'} class=${message.error ? 'text-destructive' : ''}>
                  ${message.text}
                </p>`
          }
        </section>
      `,
      root,
    );
  }

  update();
}
