import { localOnly } from './local-only.ts';
import { LOCAL_OWNER, readLibraryOwner, setLibraryOwner, UNVERIFIED_OWNER } from './services/library-owner.ts';
import { takeOverLinkedGuests } from './services/linked-guests.ts';
import { onPlayerLangChange } from './player-copy.ts';
import { defineServiceUI, watchPageLoads } from '@be-music/service-web-theme/client';
import { render } from 'lit';
import {
  configureBGAVideoWorkers,
  configureBrowserWorkers,
  setBrowserWorkerCount,
  disposeBrowserWorkers,
} from '@be-music/player-browser/compute';
import { configureLoudnessMeasurementStore } from '@be-music/player-browser/audio';
import { createIndexedDBLoudnessStore } from './services/loudness-database.ts';
import { readPageOptionSettings } from './option-settings.ts';
import { optionSettingsSync } from './option-settings-sync.ts';
import { flushSharedStoresOnLeave } from './shared-store.ts';
import { defaultStorage } from './player-storage.ts';
// The player's bootstrap: the page's markup, the browser check, the device classes and the Help modal, then the app
// (`app/app.ts`) once the UI fonts are ready, with the test hook installed over it before it starts.
import { checkBrowserCompat } from '@be-music/player-browser/collection';
import { PlayApp } from './app/app.ts';
import { renderStartAccountLoading } from './scoreboard-ui.ts';
import { wireHelpModal } from './help-modal.ts';
import { applyPlayerLanguage } from './player-language.ts';
import { wireInstallButton } from './install-button.ts';
import { installDialogShortcuts } from './ui/dialog-shortcuts.ts';
import { bindPlayerHeader, mountPlayerHeader } from './player-header.ts';
import { PLAYER_APP_TEMPLATE } from './dom-template.ts';
import { renderBrowserCompatPanel } from './compat-panel.ts';
import { readDeviceSignals, resolveDeviceProfile } from './device-profile.ts';
import { waitForDefaultUIFonts } from './services/built-in-skins.ts';
import { isTestHookEnabled, TestHookRecorder } from './test-hook.ts';
import { liveTestHookState } from './services/test-hook.ts';
import { registerServiceWorker, shouldRegisterServiceWorker } from './service-worker/register.ts';
import './web-fonts.ts';
import './styles.css';

configureBrowserWorkers(() => new Worker(new URL('./compute-worker.ts', import.meta.url), { type: 'module' }));
// A BGA video the browser can't play streams through these while ffmpeg.wasm transcodes it.
configureBGAVideoWorkers({
  createDecodeWorker: () => new Worker(new URL('./bga-decode-worker.ts', import.meta.url), { type: 'module' }),
  createEncodeWorker: () => new Worker(new URL('./bga-encode-worker.ts', import.meta.url), { type: 'module' }),
});
// Loudness normalization measures a chart's mix once and keeps the result in IndexedDB.
configureLoudnessMeasurementStore(createIndexedDBLoudnessStore());
window.addEventListener('online', () => void optionSettingsSync.retryPendingEdits());
// What waits to be stored goes first: with an edit of a list, the settings that go to the account are written as well.
flushSharedStoresOnLeave(window);
window.addEventListener('pagehide', (event) => {
  void optionSettingsSync.flush();
  if (!event.persisted) disposeBrowserWorkers();
});

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) {
  throw new Error('missing #app');
}

defineServiceUI();
watchPageLoads();
render(PLAYER_APP_TEMPLATE, app);
renderStartAccountLoading(app);

// Browser compatibility probe runs first so the drop card paints the readiness verdict immediately on first render. We
// do this BEFORE constructing the player app so that even a hard-fail (Pixi `Application.init()` throwing on a no-WebGL2
// browser) still leaves the user looking at the unsupported-browser message rather than a blank canvas.
const browserCompat = checkBrowserCompat();
if (!browserCompat.ok) app.querySelector('.shell')?.classList.add('drop-prompt-open');
renderBrowserCompatPanel(browserCompat);
onPlayerLangChange(() => renderBrowserCompatPanel(browserCompat));

// Phones and tablets: lighter chrome over the stage, touch play controls, and a rotate prompt on phones held upright
// (see the `html.touch-first` / `html.phone` rules in styles.css).
const deviceProfile = resolveDeviceProfile(readDeviceSignals());
document.documentElement.classList.add('dark');
document.documentElement.classList.toggle('touch-first', deviceProfile.touchFirst);
document.documentElement.classList.toggle('phone', deviceProfile.phone);

// Wire up the bottom-right Help button + unified Help / OSS modal. The acknowledgement list is rendered lazily on first
// open of the OSS tab, so the initial paint isn't blocked on rendering ~30 dependency cards.
const header = document.querySelector<HTMLElement>('#player-service-header');
if (header !== null) {
  mountPlayerHeader(header);
  bindPlayerHeader({ selectLanguage: applyPlayerLanguage });
}
wireHelpModal();
wireInstallButton();
installDialogShortcuts();

// The installable app's offline shell (`service-worker/`): production builds only, and never under the test hook.
if (
  !localOnly &&
  shouldRegisterServiceWorker({
    production: import.meta.env.PROD,
    testHook: isTestHookEnabled(window.location.href, import.meta.env.DEV),
    supported: 'serviceWorker' in navigator,
  })
) {
  registerServiceWorker(navigator.serviceWorker);
}

/** Finds out whose page it is, and brings in what the account has elsewhere and what its guests left. */
async function openLibrary(): Promise<void> {
  if (localOnly) return setLibraryOwner(LOCAL_OWNER);
  const page = await readLibraryOwner();
  setLibraryOwner(page?.owner ?? UNVERIFIED_OWNER);
  await optionSettingsSync.reconcile();
  if (page?.hasLinkedGuests) await takeOverLinkedGuests();
}

void Promise.all([waitForDefaultUIFonts(), openLibrary()]).finally(() => {
  // The owner is known and the account's copy is in, so this is the page's one read of the stored settings.
  const settings = readPageOptionSettings(defaultStorage());
  if (settings.workerCount !== undefined) setBrowserWorkerCount(settings.workerCount);
  // `window.__beMusicTest` for the end-to-end suite (`?e2e=1` or a development build; `test-hook.ts`).
  const testHook = isTestHookEnabled(window.location.href, import.meta.env.DEV) ? new TestHookRecorder() : undefined;
  const player = new PlayApp({
    elements: {
      stage: document.querySelector<HTMLDivElement>('#stage')!,
      shell: document.querySelector<HTMLDivElement>('.shell')!,
      chartInput: document.querySelector<HTMLInputElement>('#songs')!,
      filesInput: document.querySelector<HTMLInputElement>('#files')!,
      searchInput: document.querySelector<HTMLInputElement>('#search')!,
      loadingOverlay: document.querySelector<HTMLDivElement>('#loading-overlay')!,
      loadingLabel: document.querySelector<HTMLDivElement>('#loading-label')!,
      loadingBarFill: document.querySelector<HTMLElement>('#loading-bar-fill')!,
      loadingCounter: document.querySelector<HTMLDivElement>('#loading-counter')!,
      loadingCancel: document.querySelector<HTMLButtonElement>('#loading-cancel')!,
    },
    deviceProfile,
    settings,
    testHook,
  });
  // Installed before the app starts, so the hook sees the first select screen come up.
  if (testHook !== undefined) {
    const testHookDeps = player.testHookDeps();
    testHook.install(window, () => liveTestHookState(testHookDeps));
  }
  player.start();
});
