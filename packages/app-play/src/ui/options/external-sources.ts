import { recordSourceAddition } from '../../services/source-additions.ts';
import './catalog-settings.css';
import { localOnly, storeLocalOnly } from '../../local-only.ts';
// The Options dialog's list of external sources, in the Library folder (docs/registry-spec.md §3.5): catalogs and
// release manifests from other sites, each with a remove button, and a field that adds one. The field reads the URL
// once to tell what it is. A Registry page or catalog URL opens the add dialog, and a Bemuse server joins the Bemuse servers.
import { html, render } from 'lit';
import { bemuseServerLabel, bemuseServerList } from '../../bemuse-server.ts';
import { playerText } from '../../player-copy.ts';
import { registryOrigin } from '../../service-links.ts';
import {
  MAX_EXTERNAL_SOURCES,
  checkExternalURL,
  detectExternalSource,
  externalSourceList,
  registryPagePathOf,
  registryRequestOf,
  type ExternalSource,
} from '../../services/external-sources.ts';
import type { LibraryService } from '../../services/library.ts';
import { fetchRegistryPage, type LibraryAddRequest } from '../../services/registry-library.ts';
import { optionSettingsSync } from '../../option-settings-sync.ts';
import { onSourceListChange, sourceFolderControl, sourceSyncStatus } from './source-sync-status.ts';
import { localized } from '../localized.ts';

function addServer(url: string, library: Pick<LibraryService, 'loadBemuseServers'>, save: () => void) {
  if (bemuseServerList.current().includes(url)) return;
  bemuseServerList.change((servers) => [...servers, url]);
  recordSourceAddition(url, Date.now());
  save();
  void library.loadBemuseServers([url]);
}

/** What a Registry URL adds: read from its path, or asked of the Registry for a page whose path has only a slug. */
function registryTargetOf(url: string) {
  const registry = registryOrigin(location.hostname);
  const request = registryRequestOf(url, registry);
  if (request !== undefined) return { ok: true as const, value: request };
  const path = registryPagePathOf(url, registry);
  return path === undefined ? undefined : fetchRegistryPage(registry, path);
}

function sourceRow(
  source: ExternalSource,
  folderOnly: boolean,
  remove: (url: string) => void,
  saveSettings: (mode: { url: string; folderOnly: boolean }) => void,
) {
  return html`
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
      ${sourceFolderControl(source.url, folderOnly, saveSettings)}
    </li>
  `;
}

/** Mounts the list into `root`, which it owns. */
export function mountExternalSourceManager(
  root: HTMLElement,
  {
    library,
    setStatus,
    saveSettings,
    openLibraryAdd,
  }: {
    library: Pick<
      LibraryService,
      'previewUpdates' | 'tableCharts' | 'explore' | 'loadBemuseServers' | 'refreshRegistryLibrary'
    >;
    setStatus: (text: string) => void;
    /** Publishes the settings, which carry the list to the player's other browsers. */
    saveSettings: (mode?: { url: string; folderOnly: boolean }) => void;
    openLibraryAdd: (request: LibraryAddRequest) => void;
  },
): void {
  let draft = '';
  const discovery = discoverySettings(library.explore, update);
  let busy = false;
  const preview = catalogPreview(library, update);
  /** The last outcome, shown under the field: the dialog has no status row of its own. */
  let message: { text: string; error: boolean } | undefined;
  const say = (text: string, error = false) => {
    message = { text, error };
    setStatus(text);
  };

  const add = async (event: Event) => {
    event.preventDefault();
    if (localOnly) return;
    const text = () => playerText().shell;
    const checked = checkExternalURL(draft);
    if (!checked.ok) {
      say(text().externalURLProblems[checked.problem], true);
      update();
      return;
    }
    const target = registryTargetOf(checked.url);
    if (target !== undefined) {
      busy = true;
      update();
      const answer = await target;
      busy = false;
      if (answer.ok) {
        draft = '';
        message = undefined;
      } else {
        say(text().registryPageFailures[answer.failure === 'not-found' ? 'not-found' : 'unavailable'], true);
      }
      update();
      if (answer.ok) openLibraryAdd(answer.value);
      return;
    }
    const isListed = (url: string) => externalSourceList.current().some((source) => source.url === url);
    const sayFull = () => say(text().externalSourceFull(MAX_EXTERNAL_SOURCES), true);
    if (isListed(checked.url)) {
      draft = '';
      update();
      return;
    }
    if (externalSourceList.current().length >= MAX_EXTERNAL_SOURCES) {
      sayFull();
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
        addServer(detected.indexURL, library, saveSettings);
        say(text().externalSourceAdded(bemuseServerLabel(detected.indexURL)));
        return;
      }
      externalSourceList.change((sources) => [...sources, { url: detected.url, kind: detected.kind }]);
      // Another tab may have filled the list while the source was read.
      if (!isListed(detected.url)) {
        sayFull();
        return;
      }
      recordSourceAddition(detected.url, Date.now());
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
    externalSourceList.change((sources) => sources.filter((source) => source.url !== url));
    recordSourceAddition(url, undefined);
    saveSettings();
    update();
  };

  let requestedLocalMode = localOnly;
  function update(): void {
    const sources = externalSourceList.current();
    const folders = new Set(optionSettingsSync.folderOnlySourceURLs);
    render(
      html`
        <section class="catalog-settings">
          <label>
            <input
              type="checkbox"
              .checked=${requestedLocalMode}
              @change=${(event: Event) => {
                const field = event.currentTarget as HTMLInputElement;
                try {
                  storeLocalOnly(field.checked);
                  requestedLocalMode = field.checked;
                } catch {
                  field.checked = requestedLocalMode;
                  say(playerText().shell.localModeError, true);
                }
                update();
              }}
            />
            ${localized('localMode')}
          </label>
          <label>
            <input
              type="checkbox"
              .checked=${library.tableCharts.playableOnly}
              @change=${(event: Event) => library.tableCharts.setPlayableOnly((event.currentTarget as HTMLInputElement).checked)}
            />
            ${localized('playableTables')}
          </label>
          <label>
            <input
              type="checkbox"
              ?disabled=${localOnly}
              .checked=${!localOnly && library.explore.visible}
              @change=${(event: Event) => {
                library.explore.setVisible((event.currentTarget as HTMLInputElement).checked);
                update();
              }}
            />
            ${localized('showDiscovery')}
          </label>
          ${preview()} ${discovery()}
          <button
            class="btn"
            type="button"
            @click=${() => {
              library.explore.restoreAll();
              say(playerText().shell.discoveryRestored);
              update();
            }}
          >
            ${localized('restoreDiscovery')}
          </button>
        </section>
        <section aria-labelledby="external-sources-heading">
          <h3 id="external-sources-heading">${localized('externalSources')}</h3>
          <p>${localized('externalSourcesHint')}</p>
          ${sourceSyncStatus()}
          ${sources.length === 0 ? html`<p class="source-list-empty">${localized('noSources')}</p>` : null}
          <ul class="remembered-folder-list library-source-list">
            ${sources.map((source) => sourceRow(source, folders.has(source.url), remove, saveSettings))}
          </ul>
          <form class="bemuse-server-form" @submit=${(event: Event) => void add(event)}>
            <input
              class="input"
              type="url"
              required
              aria-label=${localized('externalSourceURL')}
              placeholder="https://"
              .value=${draft}
              ?disabled=${busy || localOnly}
              @input=${(event: Event) => {
                draft = (event.target as HTMLInputElement).value;
              }}
            />
            <button type="submit" class="btn" ?disabled=${busy || localOnly}>${localized('addExternalSource')}</button>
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

  onSourceListChange(externalSourceList, update);
  update();
}

function discoverySettings(explore: LibraryService['explore'], update: () => void) {
  let minLevel = explore.levelRange?.[0]?.toString() ?? '';
  let maxLevel = explore.levelRange?.[1]?.toString() ?? '';
  let invalidRange = false;
  let refreshing = false;
  let progress: Awaited<ReturnType<typeof explore.extendDiscovery>> | undefined;
  let result: boolean | undefined;
  return () =>
    html` <fieldset ?disabled=${localOnly || !explore.visible}>
      <legend>${localized('discoveryRange')}</legend>
      <label
        >${localized('discoveryMin')}<input
          type="number"
          step="any"
          .value=${minLevel}
          @input=${(e: Event) => {
            minLevel = (e.currentTarget as HTMLInputElement).value;
          }}
      /></label>
      <label
        >${localized('discoveryMax')}<input
          type="number"
          step="any"
          .value=${maxLevel}
          @input=${(e: Event) => {
            maxLevel = (e.currentTarget as HTMLInputElement).value;
          }}
      /></label>
      <button
        type="button"
        class="btn"
        @click=${() => {
          invalidRange = !minLevel || !maxLevel || !explore.setLevelRange([Number(minLevel), Number(maxLevel)]);
          update();
        }}
      >
        ${localized('discoveryApply')}
      </button>
      <button
        type="button"
        class="btn"
        @click=${() => {
          minLevel = maxLevel = '';
          invalidRange = false;
          explore.setLevelRange(undefined);
          update();
        }}
      >
        ${localized('discoveryReset')}
      </button>
      ${invalidRange ? html`<p role="alert">${localized('discoveryInvalid')}</p>` : null}
      <button
        type="button"
        class="btn"
        ?disabled=${refreshing || explore.needsRefresh || progress === 'complete'}
        @click=${async () => {
          refreshing = true;
          result = undefined;
          progress = undefined;
          update();
          try {
            progress = await explore.extendDiscovery();
          } finally {
            refreshing = false;
            update();
          }
        }}
      >
        ${localized('discoveryExtend')}
      </button>
      ${progress ? html`<p role="status">${localized(progress === 'complete' ? 'discoveryComplete' : progress === 'more' ? 'discoveryMore' : 'discoveryExtendFailed')}</p>` : null}
      <button
        type="button"
        class="btn"
        ?disabled=${refreshing}
        @click=${async () => {
          refreshing = true;
          progress = undefined;
          result = undefined;
          update();
          try {
            result = await explore.refresh();
          } finally {
            refreshing = false;
            update();
          }
        }}
      >
        ${localized('discoveryRefresh')}
      </button>
      ${explore.needsRefresh ? html`<p role="status">${localized('discoveryChanged')}</p>` : null}
      <span role="status"
        >${result === undefined ? null : result ? localized('discoveryUpdated') : localized('discoveryKept')}</span
      >
    </fieldset>`;
}

function catalogPreview(library: Pick<LibraryService, 'previewUpdates'>, update: () => void) {
  let checking = false;
  let counts: Awaited<ReturnType<LibraryService['previewUpdates']>> | 'failed' | undefined;
  async function checkUpdates() {
    if (checking || localOnly) return;
    checking = true;
    update();
    try {
      counts = await library.previewUpdates(AbortSignal.timeout(30000));
    } catch {
      counts = 'failed';
    } finally {
      checking = false;
      update();
    }
  }

  return () => {
    const snapshot = counts;
    return html`<button class="btn" type="button" ?disabled=${checking || localOnly} @click=${checkUpdates}>
        ${localized('catalogCheck')}
      </button>
      <p role="status">
        ${checking ? localized('catalogChecking') : snapshot === 'failed' ? localized('catalogFailed') : snapshot ? localized(() => playerText().shell.catalogCounts(snapshot.changed, snapshot.total, snapshot.failed)) : null}
      </p>`;
  };
}
