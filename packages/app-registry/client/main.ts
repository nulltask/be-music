import { mountEditor } from './editor.ts';
import { mountDialogOpeners, openDialogOfFragment, openDialogsOnLoad } from './dialog.ts';
import { guardForms } from './forms.ts';
import { mountInPlaceUpdates } from './in-place.ts';
import { mountSuggest } from './suggest.ts';
import { animateJobProgress } from './job-progress.ts';
import { mountUpload } from './upload.ts';

// Every author page's forms wait for a good session before they post (client/forms.ts).
guardForms(document);
// The dialogs' opening buttons, among them the Publisher switcher's that makes a Team.
mountDialogOpeners(document);
// The draft page's registration when the next step waits for it.
openDialogsOnLoad(document);
// The dialog a New menu link from another page asks for.
openDialogOfFragment(document, location, history);
// The draft page's upload section; the pages render everything else on the server.
for (const root of document.querySelectorAll<HTMLElement>('[data-upload]')) mountUpload(root);
animateJobProgress(document);
// Forms that act on the page and the poll of a page that waits for a job update it in place (src/pages/in-place.ts).
mountInPlaceUpdates((opensDialog) => {
  animateJobProgress(document);
  for (const input of document.querySelectorAll<HTMLInputElement>('input[data-suggest-url]')) mountSuggest(input);
  if (opensDialog) openDialogsOnLoad(document);
});
// Mount suggestions on server-rendered fields. Each row editor mounts its own.
for (const input of document.querySelectorAll<HTMLInputElement>('input[data-suggest-url]')) mountSuggest(input);
for (const root of document.querySelectorAll<HTMLElement>('[data-editor]')) mountEditor(root);
