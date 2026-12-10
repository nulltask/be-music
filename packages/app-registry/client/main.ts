import { mountDialogOpeners, openDialogsOnLoad } from './dialog.ts';
import { guardForms } from './forms.ts';
import { mountSuggest } from './suggest.ts';
import { animateJobProgress } from './job-progress.ts';
import { mountUpload } from './upload.ts';

// Every author page's forms wait for a good session before they post (client/forms.ts).
guardForms(document);
// The Publisher switcher's dialog that makes a Team.
mountDialogOpeners(document);
// The draft page's registration when the next step waits for it.
openDialogsOnLoad(document);
// The draft page's upload section; the pages render everything else on the server.
for (const root of document.querySelectorAll<HTMLElement>('[data-upload]')) mountUpload(root);
animateJobProgress(document);
// A field that suggests Releases by title or artist (the Compilation page's entries).
for (const input of document.querySelectorAll<HTMLInputElement>('input[data-suggest-url]')) mountSuggest(input);
