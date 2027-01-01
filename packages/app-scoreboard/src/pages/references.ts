import { html, renderHTML } from '@be-music/service-web-theme/server';
import { READER_PATH } from './reference.generated.ts';
import { Layout, PageHeader } from './layout.ts';
import { meta, notFound, pageMessages, PAGE_CACHE, type PageContext } from './page.ts';

export function referencesPage(c: PageContext) {
  if (c.env.SHOW_REFERENCE_SCORES !== 'true') return notFound(c, 'page');
  const t = pageMessages(c).references;
  c.header('cache-control', PAGE_CACHE);
  return c.html(
    renderHTML(
      Layout({
        meta: { ...meta(c, t.title, t.lead, [{ label: t.title }]), noindex: true },
        children: html`${PageHeader({ title: t.title, children: t.lead })}
          <div class="grid gap-4 text-sm md:grid-cols-3 md:gap-6">
            <section class="space-y-1">
              <h2 class="font-semibold">${t.supported}</h2>
              <ul class="list-disc ps-5">
                <li>${t.lr2}</li>
                <li>${t.beatoraja}</li>
              </ul>
              <p class="text-muted-foreground">${t.limits}</p>
            </section>
            <section class="space-y-1">
              <h2 class="font-semibold">${t.storage}</h2>
              <p>${t.local}</p>
            </section>
            <section class="space-y-1">
              <h2 class="font-semibold">${t.overwrite}</h2>
              <p>${t.replacement}</p>
            </section>
          </div>
          <be-music-references reader=${READER_PATH}></be-music-references>`,
      }),
    ),
  );
}
