import { mountUpload } from './upload.ts';

// The draft page's upload section; the pages render everything else on the server.
for (const root of document.querySelectorAll<HTMLElement>('[data-upload]')) mountUpload(root);
