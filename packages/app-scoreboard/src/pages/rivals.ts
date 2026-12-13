import type { PageContent } from './template.ts';
import { html, renderHTML } from '@be-music/service-web-theme/server';
import { openDatabase } from '../db/client.ts';
import { listBlocks, listRivals, loadAllowRivals, resolveRivalLimit, type RivalPlayer } from '../rivals.ts';
import { Avatar, Tag } from './components/basics.ts';
import { Layout, PageHeader } from './layout.ts';
import { meta, PAGE_CACHE, pageMessages, type PageContext } from './page.ts';
import type { Messages } from './i18n/index.ts';

function Card(props: { title: string; description?: string; children: PageContent }) {
  return html`<section class="card gap-4" data-size="sm">
    <header>
      <h2>${props.title}</h2>
      ${props.description !== undefined ? html`<p>${props.description}</p>` : null}
    </header>
    <div class="space-y-4 px-4">${props.children}</div>
  </section>`;
}

/** A list of players, each with one button that acts on them (`data-account-action`, wired by client/main.ts). */
function PlayerRows(
  props: { players: readonly RivalPlayer[]; empty: string; action: string; actionLabel: string },
  messages: Messages,
) {
  if (props.players.length === 0) return html`<p class="text-muted-foreground text-sm">${props.empty}</p>`;
  return html`<ul class="divide-y">
    ${props.players.map(
      (player) =>
        html`<li class="flex items-center gap-3 py-2">
          <a class="flex min-w-0 flex-1 items-center gap-3 hover:underline" href=${`/players/${player.handle}`}
            >${Avatar({ src: player.avatarUrl, size: 32 })}<span class="min-w-0 truncate"
              >${player.displayName}<span class="text-muted-foreground ms-2 text-sm">@${player.handle}</span></span
            >${player.anonymous ? Tag({ children: html`${messages.lists.anonymous}` }) : null}</a
          ><button
            type="button"
            class="btn"
            data-size="sm"
            data-variant="outline"
            data-account-action=${props.action}
            data-player-handle=${player.handle}
          >
            ${props.actionLabel}
          </button>
        </li>`,
    )}
  </ul>`;
}

/**
 * The signed-in player's rivals: the players they follow, whether others may add them, and the players they block
 * (docs/scoreboard.md section 9). The buttons are wired by the client script, which calls the rival API.
 */
export async function rivalsPage(c: PageContext<'/rivals'>) {
  const viewer = c.get('viewer');
  c.header('cache-control', PAGE_CACHE);
  const messages = pageMessages(c);
  const t = messages.rivals;
  const pageMeta = { ...meta(c, t.title, t.description, [{ label: t.title, kind: 'rivals' as const }]), noindex: true };
  if (viewer === null) {
    return c.html(
      renderHTML(
        Layout({
          meta: pageMeta,
          children: html`${PageHeader({ title: t.title, kind: 'rivals', children: html`${t.signedOutLead}` })}${Card({
            title: messages.settings.signIn,
            children: html`<button type="button" class="btn" data-account-action="open-sign-in">
              ${messages.account.signIn}
            </button>`,
          })}`,
        }),
      ),
    );
  }
  const db = openDatabase(c.env.DB);
  const [rivals, blocks, allowRivals] = await Promise.all([
    listRivals(db, viewer.userId),
    listBlocks(db, viewer.userId),
    loadAllowRivals(db, viewer.userId),
  ]);
  const limit = resolveRivalLimit(c.env.RIVAL_LIMIT);
  return c.html(
    renderHTML(
      Layout({
        meta: pageMeta,
        children: html`${PageHeader({ title: t.title, kind: 'rivals', children: html`${t.lead}` })}
          <be-music-status class="text-destructive text-sm" data-rival-status role="status" hidden></be-music-status>
          ${Card({
            title: t.yourRivals,
            description: t.yourRivalsLead(rivals.length, limit),
            children: PlayerRows(
              { players: rivals, empty: t.noRivals, action: 'remove-rival', actionLabel: t.remove },
              messages,
            ),
          })}${Card({
            title: t.allow,
            description: allowRivals ? t.allowOnLead : t.allowOffLead,
            children: html`<div>
              <button
                type="button"
                class="btn"
                data-variant="outline"
                data-account-action=${allowRivals ? 'disallow-rivals' : 'allow-rivals'}
              >
                ${allowRivals ? t.disallow : t.allowAgain}
              </button>
            </div>`,
          })}${Card({
            title: t.blocks,
            description: t.blocksLead,
            children: PlayerRows(
              { players: blocks, empty: t.noBlocks, action: 'unblock-player', actionLabel: t.unblock },
              messages,
            ),
          })}`,
      }),
    ),
  );
}
