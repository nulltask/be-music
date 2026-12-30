import { RivalStatus } from './components/lists.ts';
import { Card } from './components/cards.ts';
import { html, nothing, renderHTML } from '@be-music/service-web-theme/server';
import { ArrowDown, ArrowUp } from 'lucide-static';
import { openDatabase } from '../db/client.ts';
import {
  listBlocks,
  listFollowers,
  listRivals,
  loadAllowRivals,
  resolveRivalLimit,
  type RivalPlayer,
} from '../rivals.ts';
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
    data-tooltip=${props.label}
    disabled=${props.order === undefined ? '' : nothing}
  >
    ${Icon({ svg: props.svg })}
  </button>`;
}

function RivalHeading(title: string, count: string) {
  return html`<span class="flex w-full items-center justify-between gap-2"
    ><span>${title}</span
    ><span class="text-muted-foreground text-sm font-normal tabular-nums whitespace-nowrap">${count}</span></span
  >`;
}

/** A button on a player's row: the account action it runs on that player (wired by client/main.ts). */
interface RowAction {
  action: string;
  label: string;
}

/**
 * A list of players, each with the buttons `actions` gives for them (`data-account-action`, wired by
 * client/main.ts) and the tag `badge` gives, if any. With `ordered`, each row also shows the rival's number
 * (`RIVAL_<n>` targets the n-th) and buttons that move it.
 */
function PlayerRows<P extends RivalPlayer>(
  props: {
    players: readonly P[];
    empty: string;
    actions: (player: P) => readonly RowAction[];
    badge?: (player: P) => string | undefined;
    ordered?: boolean;
  },
  messages: Messages,
) {
  if (props.players.length === 0) return html`<p class="text-muted-foreground text-sm">${props.empty}</p>`;
  const t = messages.rivals;
  const last = props.players.length - 1;
  const badgeOf = (player: P) => {
    const label = props.badge?.(player);
    return label === undefined ? null : Tag({ children: html`${label}` });
  };
  return html`<ul class="divide-y">
    ${props.players.map(
      (player, index) =>
        html`<li data-rival-scope class="space-y-2 py-2">
          <div class="flex items-center gap-3">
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
              >${player.anonymous ? Tag({ children: html`${messages.lists.anonymous}` }) : null}${badgeOf(player)}</a
            >${props
              .actions(player)
              .map(
                (button) =>
                  html`<button
                    type="button"
                    class="btn"
                    data-size="sm"
                    data-variant="outline"
                    data-account-action=${button.action}
                    data-player-handle=${player.handle}
                    data-block-name=${button.action === 'block-player' ? player.displayName : nothing}
                  >
                    ${button.label}
                  </button>`,
              )}
          </div>
          ${RivalStatus()}
        </li>`,
    )}
  </ul>`;
}

/**
 * The signed-in player's rivals: the players they follow, the players who follow them (shown to them alone), whether
 * others may add them, and the players they block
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
          children: html`${PageHeader({ title: t.title, kind: 'rivals', children: html`${t.lead}` })}${Card({
            title: t.signInTitle,
            description: t.signInLead,
            children: html`<button type="button" class="btn" data-account-action="open-sign-in">
              ${messages.settings.signIn}
            </button>`,
          })}`,
        }),
      ),
    );
  }
  const db = openDatabase(c.env.DB);
  const [rivals, followers, blocks, allowRivals] = await Promise.all([
    listRivals(db, viewer.userId),
    listFollowers(db, viewer.userId),
    listBlocks(db, viewer.userId),
    loadAllowRivals(db, viewer.userId),
  ]);
  const limit = resolveRivalLimit(c.env.RIVAL_LIMIT);
  return c.html(
    renderHTML(
      Layout({
        meta: pageMeta,
        children: html`${PageHeader({ title: t.title, kind: 'rivals', children: html`${t.lead}` })}
        ${Card({
          title: RivalHeading(t.yourRivals, t.rivalCount(rivals.length, limit)),
          description: t.yourRivalsLead,
          children: html`<details class="text-sm">
              <summary class="cursor-pointer">${t.guide}</summary>
              <dl class="mt-3 space-y-3">
                ${[
                  [t.orderTitle, t.orderHint],
                  [t.playTitle, t.playHint],
                  [t.privacyTitle, t.privacyHint],
                ].map(
                  ([title, hint]) =>
                    html`<div>
                      <dt class="font-medium">${title}</dt>
                      <dd class="text-muted-foreground">${hint}</dd>
                    </div>`,
                )}
              </dl>
            </details>
            ${PlayerRows(
              {
                players: rivals,
                empty: t.noRivals,
                actions: () => [{ action: 'remove-rival', label: t.remove }],
                ordered: true,
              },
              messages,
            )}`,
        })}${Card({
          title: RivalHeading(t.followers, messages.count.players(followers.length)),
          description: t.followersLead,
          children: PlayerRows(
            {
              players: followers,
              empty: allowRivals ? t.noFollowers : t.noFollowersDisallowed,
              // Adding back is offered only where it is not done; blocking drops the follower (section 9).
              actions: (follower) => [
                ...(follower.mutual ? [] : [{ action: 'add-rival', label: t.addBack }]),
                { action: 'block-player', label: t.block },
              ],
              badge: (follower) => (follower.mutual ? t.mutual : undefined),
            },
            messages,
          ),
        })}${Card({
          title: t.allow,
          description: allowRivals ? t.allowOnLead : t.allowOffLead,
          children: html`<div data-rival-scope class="space-y-2">
              <button
                type="button"
                class="btn"
                data-variant="outline"
                data-account-action=${allowRivals ? 'open-stop-rivals' : 'allow-rivals'}
              >
                ${allowRivals ? t.disallow : t.allowAgain}
              </button>
              ${RivalStatus()}
            </div>
            ${
              allowRivals
                ? html`<dialog
                    class="dialog"
                    id="stop-rivals"
                    aria-labelledby="stop-rivals-title"
                    aria-describedby="stop-rivals-description"
                  >
                    <div>
                      <header>
                        <h2 id="stop-rivals-title">${t.stopTitle}</h2>
                        <p id="stop-rivals-description">${t.stopDescription(followers.length)}</p>
                      </header>
                      <footer>
                        <button
                          type="button"
                          class="btn"
                          data-variant="outline"
                          data-account-action="close-dialogs"
                          autofocus
                        >
                          ${t.cancel}
                        </button>
                        <button
                          type="button"
                          class="btn"
                          data-variant="destructive"
                          data-account-action="disallow-rivals"
                        >
                          ${t.disallow}
                        </button>
                      </footer>
                    </div>
                  </dialog>`
                : nothing
            }`,
        })}${Card({
          title: RivalHeading(t.blocks, messages.count.players(blocks.length)),
          description: t.blocksLead,
          children: PlayerRows(
            { players: blocks, empty: t.noBlocks, actions: () => [{ action: 'unblock-player', label: t.unblock }] },
            messages,
          ),
        })}`,
      }),
    ),
  );
}
