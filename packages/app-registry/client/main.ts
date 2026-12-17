import { defineServiceUI } from '@be-music/service-web-theme/client';
import { startReorder } from './reorder.ts';
import { mountEditor } from './editor.ts';
import { mountDialogOpeners, openDialogOfFragment, openDialogsOnLoad } from './dialog.ts';
import { guardForms } from './forms.ts';
import { mountInPlaceUpdates } from './in-place.ts';
import { mountNavigation } from './navigation.ts';
import { mountSuggest } from './suggest.ts';
import { animateJobProgress } from './job-progress.ts';
import { mountUpload } from './upload.ts';
import { dockUploads, isLive, returnUploads } from './upload-dock.ts';
import { mountAvatarShrink } from './avatar.ts';
import { mountPlayDialog } from './play-dialog.ts';
import { mountCopyButtons } from './copy.ts';

// Shared elements, among them the dates the pages show in the viewer's zone.
defineServiceUI();
// The listeners below sit on the document, so they serve every page this tab opens, in place or by navigation.
// Every author page's forms wait for a good session before they post (client/forms.ts).
guardForms(document);
// The dialogs' opening buttons, among them the Publisher switcher's that makes a Team.
mountDialogOpeners(document);
// Forms that act on the page and the poll of a page that waits for a job update it in place (src/pages/in-place.ts).
mountInPlaceUpdates((opensDialog) => {
  animateJobProgress(document);
  enablePackageGrips();
  mountSuggestions();
  if (opensDialog) openDialogsOnLoad(document);
});
// A play link asks, in a dialog, whether to add the track to the library first.
mountPlayDialog(document);
// A copy button copies its value, such as a difficulty table's URL, and says so.
mountCopyButtons(document);
// Links between the Registry's pages swap the page in, so an upload goes on in the dock (client/upload-dock.ts).
mountNavigation({
  leaving: dockUploads,
  arrived: () => {
    returnUploads();
    setUpPage();
  },
});

/** What each page sets up on its own elements: on load, and again for each page a navigation brings in. */
function setUpPage() {
  // The draft page's registration when the next step waits for it.
  openDialogsOnLoad(document);
  // The dialog a New menu link from another page asks for.
  openDialogOfFragment(document, location, history);
  // The upload sections; an upload that came back from the dock is running already.
  for (const root of document.querySelectorAll<HTMLElement>('[data-upload]')) if (!isLive(root)) mountUpload(root);
  animateJobProgress(document);
  // Mount suggestions on server-rendered fields. Each row editor mounts its own.
  mountSuggestions();
  for (const root of document.querySelectorAll<HTMLElement>('[data-editor]')) mountEditor(root);
  // A Team's avatar is shrunk before it is sent.
  mountAvatarShrink(document);
  enablePackageGrips();
}
setUpPage();

function mountSuggestions() {
  for (const input of document.querySelectorAll<HTMLInputElement>('input[data-suggest-url]')) mountSuggest(input);
}

// Package entries save in one generation-checked request, even when the drag crosses many rows.
function enablePackageGrips() {
  for (const grip of document.querySelectorAll<HTMLElement>('[data-package-release]')) grip.hidden = false;
}
document.addEventListener('pointerdown', (event) => {
  const grip = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-package-release]') : null;
  const list = grip?.closest('ol');
  const form = document.querySelector<HTMLFormElement>('form[data-package-move]');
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
