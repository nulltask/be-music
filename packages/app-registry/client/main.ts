import { guardForms } from './forms.ts';
import { mountUpload } from './upload.ts';

// Every author page's forms wait for a good session before they post (client/forms.ts).
guardForms(document);
// The draft page's upload section; the pages render everything else on the server.
for (const root of document.querySelectorAll<HTMLElement>('[data-upload]')) mountUpload(root);
