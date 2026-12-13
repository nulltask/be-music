import { html, renderHTML } from '@be-music/service-web-theme/server';
import { READER_PATH } from './reference.generated.ts';
import { Layout, PageHeader } from './layout.ts';
import { meta, pageMessages, PAGE_CACHE, type PageContext } from './page.ts';

export function referencesPage(c: PageContext) {
  const t = pageMessages(c).references;
  c.header('cache-control', PAGE_CACHE);
  return c.html(
    renderHTML(
      Layout({
        meta: { ...meta(c, t.title, t.lead, [{ label: t.title }]), noindex: true },
        children: html`${PageHeader({ title: t.title, children: t.lead })}
          <p class="text-sm">${t.local}</p>
          <be-music-references reader=${READER_PATH}></be-music-references>`,
      }),
    ),
  );
}
