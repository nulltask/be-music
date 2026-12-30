import { CodeXml, Download, FileMusic, Trophy, UserRound } from 'lucide-static';
import { Icon } from './components/icon.ts';
import { html, renderHTML } from '@be-music/service-web-theme/server';
import { ABOUT } from './about-content.ts';
import { Layout, PageHeader } from './layout.ts';
import { meta, PAGE_CACHE, pageLocale, type PageContext } from './page.ts';

const featureIcons = { charts: FileMusic, replays: Download, accounts: UserRound, bests: Trophy, open: CodeXml };

/** What the Scoreboard is and how it counts a play: scoring, charts, accounts, checks, and its beta state. */
export function aboutPage(c: PageContext<'/about'>) {
  c.header('cache-control', PAGE_CACHE);
  const content = ABOUT[pageLocale(c)];
  return c.html(
    renderHTML(
      Layout({
        meta: meta(c, content.title, content.description, [{ label: content.title, kind: 'about' }]),
        children: html`${PageHeader({ title: content.heading, kind: 'about', children: html`${content.lead}` })}
          <section aria-labelledby="different" class="space-y-3">
            <h2 id="different" class="text-base font-semibold tracking-tight">${content.apart}</h2>
            <ul class="grid gap-3 sm:grid-cols-3">
              ${content.highlights.map(
                (item) =>
                  html`<li class="card flex flex-col gap-2 px-4 py-4">
                    <h3 class="text-sm font-semibold">${item.title}</h3>
                    <p class="text-muted-foreground text-sm leading-relaxed">${item.text}</p>
                    <a class="text-foreground mt-auto pt-1 text-xs underline underline-offset-4" href=${`#${item.more}`}
                      >${item.link} <span aria-hidden="true">↓</span></a
                    >
                  </li>`,
              )}
            </ul>
            <ul class="grid gap-x-6 gap-y-5 pt-3 text-sm sm:grid-cols-2">
              ${content.also.map(
                (item) =>
                  html`<li class="flex items-start gap-2.5">
                    ${Icon({ svg: featureIcons[item.more], class: 'mt-0.5 text-muted-foreground' })}
                    <div class="space-y-1">
                      <h3 class="font-semibold">
                        <a class="text-foreground underline-offset-4 hover:underline" href=${`#${item.more}`}
                          >${item.title}</a
                        >
                      </h3>
                      <p class="text-muted-foreground leading-relaxed">${item.text}</p>
                    </div>
                  </li>`,
              )}
            </ul>
          </section>
          <div class="space-y-8">${content.body()}</div>`,
      }),
    ),
  );
}
