import './embed.ts';
import { defineNotificationUI, stopPushForSignOut } from '@be-music/service-notifications/client';
import { defineServiceUI, watchPageLoads } from '@be-music/service-web-theme/client';
import { startReorder } from './reorder.ts';
import { mountDialogFrames, mountDialogOpeners, openDialogOfFragment, openDialogsOnLoad } from './dialog.ts';
import { setUpElements } from './elements.ts';
import { guardForms } from './forms.ts';
import { mountInPlaceUpdates } from './in-place.ts';
import { mountNavigation } from './navigation.ts';
import { mountRegistrationKeeper } from './registration-notice.ts';
import { syncPublicSettings } from './bulk-review.ts';
import { dockUploads, returnUploads } from './upload-dock.ts';
import { mountAvatarShrink } from './avatar.ts';

// Shared elements, among them the dates the pages show in the viewer's zone.
defineServiceUI();
defineNotificationUI();
// This browser's pushes end with the session, so whoever signs in next does not get them.
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !new URL(form.action).pathname.endsWith('/api/auth/sign-out')) return;
  event.preventDefault();
  void stopPushForSignOut().then(() => form.submit());
});
// The pages that load the plain way, such as a sign-in.
watchPageLoads();
// The listeners below sit on the document, so they serve every page this tab opens, in place or by navigation.
// Every author page's forms wait for a good session before they post (client/forms.ts).
guardForms(document);
// The dialogs' opening buttons, among them the Publisher switcher's that makes a Team.
mountDialogOpeners(document);
mountDialogFrames(document);
// The draft page's registration stays in this tab until it is sent or discarded.
mountRegistrationKeeper(document);
document.addEventListener('change', (event) => {
  const field = event.target;
  if (field instanceof HTMLSelectElement && field.name === 'visibility') {
    const options = field.form?.querySelector<HTMLFieldSetElement>('[data-public-settings]');
    if (options) options.disabled = field.value !== 'public';
  }
  if (field instanceof HTMLInputElement && field.name === 'releaseVisibility' && field.form?.id === 'settings-form')
    syncPublicSettings(field.form);
});
// Forms that act on the page and the poll of a page that waits for a job update it in place (src/pages/in-place.ts).
mountInPlaceUpdates((opensDialog) => {
  returnUploads();
  setUpElements(document);
  if (opensDialog) openDialogsOnLoad(document);
});
// A Team's avatar is shrunk before it is sent.
mountAvatarShrink(document);
// Links between the Registry's pages swap the page in, so an upload goes on in the dock (client/upload-dock.ts).
mountNavigation({
  leaving: dockUploads,
  arrived: () => {
    returnUploads();
    setUpPage();
  },
});

/** What each page sets up: on load, and again for each page a navigation brings in. */
function setUpPage() {
  // The draft page's registration when the next step waits for it.
  openDialogsOnLoad(document);
  // The dialog a New menu link from another page asks for.
  openDialogOfFragment(document, location, history);
  setUpElements(document);
}
setUpPage();

// A Release dragged by its grip to another place in a Package (client/elements.ts shows the grips).
document.addEventListener('pointerdown', (event) => {
  const grip = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-package-release]') : null;
  const list = grip?.closest('ol');
  const form = document.querySelector<HTMLFormElement>('[data-package-move] form');
  if (!grip || !list || !form) return;
  const rows = [...list.querySelectorAll<HTMLElement>(':scope > li')];
  startReorder(event, grip, rows, rows.indexOf(grip.closest('li')!), (to) => {
    const target = rows[to]?.querySelector<HTMLElement>('[data-package-release]');
    if (!target) return;
    form.querySelector<HTMLInputElement>('[name=releaseId]')!.value = grip.dataset.packageRelease!;
    form.querySelector<HTMLInputElement>('[name=targetId]')!.value = target.dataset.packageRelease!;
    form.requestSubmit();
  });
});
