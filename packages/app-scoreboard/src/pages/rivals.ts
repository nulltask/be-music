import { Card } from './components/cards.ts';
import { html, nothing, renderHTML } from '@be-music/service-web-theme/server';
import { ArrowDown, ArrowUp } from 'lucide-static';
import { openDatabase } from '../db/client.ts';
import { listBlocks, listRivals, loadAllowRivals, resolveRivalLimit, type RivalPlayer } from '../rivals.ts';
import { Avatar, Tag } from './components/basics.ts';
import { Icon } from './components/icon.ts';
import { Layout, PageHeader } from './layout.ts';
import { meta, PAGE_CACHE, pageMessages, type PageContext } from './page.ts';
import type { Messages } from './i18n/index.ts';

/** The handles of `players` with the one at `from` moved to `to`: the order a move button sends. */
export function movedRivalOrder(players: readonly { handle: string }[], from: number, to: number): string[] {
  const handles = players.map((player) => player.handle);
  const [moved] = handles.splice(from, 1);
  if (moved !== undefined) handles.splice(to, 0, moved);
  return handles;
}

/** A button that moves a rival one place up or down: it sends the whole new order (`reorder-rivals`). */
function MoveButton(props: { order: string[] | undefined; label: string; svg: string }) {
  return html`<button
    type="button"
    class="btn"
    data-size="icon-sm"
    data-variant="ghost"
    data-account-action="reorder-rivals"
    data-rival-order=${props.order === undefined ? nothing : JSON.stringify(props.order)}
    aria-label=${props.label}
    title=${props.label}
    disabled=${props.order === undefined ? '' : nothing}
  >
    ${Icon({ svg: props.svg })}
  </button>`;
}

/**
 * A list of players, each with one button that acts on them (`data-account-action`, wired by client/main.ts). With
 * `ordered`, each row also shows the rival's number (`RIVAL_<n>` targets the n-th) and buttons that move it.
 */
function PlayerRows(
  props: { players: readonly RivalPlayer[]; empty: string; action: string; actionLabel: string; ordered?: boolean },
  messages: Messages,
) {
  if (props.players.length === 0) return html`<p class="text-muted-foreground text-sm">${props.empty}</p>`;
  const t = messages.rivals;
  const last = props.players.length - 1;
  return html`<ul class="divide-y">
    ${props.players.map(
      (player, index) =>
        html`<li class="flex items-center gap-3 py-2">
          ${
            props.ordered === true
              ? html`<span class="w-8 shrink-0 text-end font-semibold tabular-nums" title=${t.numberHelp(index + 1)}
                    >${index + 1}</span
                  ><span class="flex shrink-0"
                    >${MoveButton({
                      order: index > 0 ? movedRivalOrder(props.players, index, index - 1) : undefined,
                      label: t.moveUp(player.displayName),
                      svg: ArrowUp,
                    })}${MoveButton({
                      order: index < last ? movedRivalOrder(props.players, index, index + 1) : undefined,
                      label: t.moveDown(player.displayName),
                      svg: ArrowDown,
                    })}</span
                  >`
              : null
          }<a class="flex min-w-0 flex-1 items-center gap-3 hover:underline" href=${`/players/${player.handle}`}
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
              { players: rivals, empty: t.noRivals, action: 'remove-rival', actionLabel: t.remove, ordered: true },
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
