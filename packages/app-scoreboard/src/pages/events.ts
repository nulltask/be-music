import type { PageContent } from './template.ts';
import { html, nothing, renderHTML } from '@be-music/service-web-theme/server';
import { openDatabase } from '../db/client.ts';
import {
  EVENT_LIMITS,
  eventPhase,
  listEventsOf,
  loadEvent,
  loadEventRelation,
  type EventDetail,
  type EventPhase,
  type EventSummary,
} from '../events.ts';
import { RULESET_IDS } from '../rulesets.ts';
import {
  Avatar,
  chartHref,
  LocalTime,
  playerHref,
  scoreHref,
  SectionHeading,
  TableCard,
  Tag,
} from './components/basics.ts';
import { RULESET_LABELS } from './format.ts';
import type { Messages } from './i18n/index.ts';
import { Layout, PageHeader } from './layout.ts';
import { displayRuleset, meta, notFound, PAGE_CACHE, pageMessages, type PageContext } from './page.ts';

export const eventHref = (eventId: string): string => `/events/${encodeURIComponent(eventId)}`;

function Card(props: { title: string; description?: string; children: PageContent }) {
  return html`<section class="card gap-4" data-size="sm">
    <header>
      <h2>${props.title}</h2>
      ${props.description !== undefined ? html`<p>${props.description}</p>` : null}
    </header>
    <div class="space-y-4 px-4">${props.children}</div>
  </section>`;
}

const Period = (period: { startsAt: number; endsAt: number }) =>
  html`${LocalTime({ at: period.startsAt })} – ${LocalTime({ at: period.endsAt })}`;

const PhaseTag = (phase: EventPhase, messages: Messages) => Tag({ children: html`${messages.events.phase[phase]}` });

function EventRows(props: { events: readonly EventSummary[]; now: number }, messages: Messages) {
  const t = messages.events;
  if (props.events.length === 0) return html`<p class="text-muted-foreground text-sm">${t.none}</p>`;
  return html`<ul class="divide-y">
    ${props.events.map(
      (entry) =>
        html`<li class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
          <a class="min-w-0 flex-1 truncate font-medium hover:underline" href=${eventHref(entry.id)}>${entry.title}</a
          >${PhaseTag(eventPhase(entry, props.now), messages)}<span class="text-muted-foreground text-xs"
            >${RULESET_LABELS[entry.ruleset] ?? entry.ruleset} · ${t.players(entry.entryCount)} · ${Period(entry)}</span
          >
        </li>`,
    )}
  </ul>`;
}

/** The form that creates an event; the client script turns its local times into instants and posts it. */
function EventForm(props: { ruleset: string }, messages: Messages) {
  const t = messages.events.form;
  return html`<form class="grid gap-4 sm:max-w-xl" data-event-form>
    <div class="grid gap-2">
      <label class="label" for="event-title">${t.title}</label
      ><input class="input" id="event-title" name="title" required maxlength=${EVENT_LIMITS.titleLength} />
    </div>
    <div class="grid gap-2">
      <label class="label" for="event-description">${t.description}</label
      ><textarea
        class="textarea"
        id="event-description"
        name="description"
        rows="2"
        maxlength=${EVENT_LIMITS.descriptionLength}
      ></textarea>
    </div>
    <div class="grid gap-4 sm:grid-cols-3">
      <div class="grid gap-2">
        <label class="label" for="event-ruleset">${t.ruleset}</label
        ><select class="select w-full" id="event-ruleset" name="ruleset">
          ${RULESET_IDS.map(
            (ruleset) =>
              html`<option value=${ruleset} ?selected=${ruleset === props.ruleset}>
                ${RULESET_LABELS[ruleset] ?? ruleset}
              </option>`,
          )}
        </select>
      </div>
      <div class="grid gap-2">
        <label class="label" for="event-starts">${t.startsAt}</label
        ><input class="input" id="event-starts" name="startsAt" type="datetime-local" required />
      </div>
      <div class="grid gap-2">
        <label class="label" for="event-ends">${t.endsAt}</label
        ><input class="input" id="event-ends" name="endsAt" type="datetime-local" required />
      </div>
    </div>
    <div class="grid gap-2">
      <label class="label" for="event-charts">${t.charts}</label
      ><textarea class="textarea font-mono text-xs" id="event-charts" name="charts" rows="4" required></textarea>
      <p class="text-muted-foreground text-xs">${t.chartsHint(EVENT_LIMITS.charts)}</p>
    </div>
    <be-music-status class="text-destructive text-sm" data-event-status role="status" hidden></be-music-status>
    <div><button type="submit" class="btn">${t.create}</button></div>
  </form>`;
}

/**
 * The signed-in player's events: those they own or joined, and the form that creates one (docs/scoreboard.md section
 * 9.1). Events are listed nowhere else; this page is the player's own index of them.
 */
export async function eventsPage(c: PageContext<'/events'>) {
  const viewer = c.get('viewer');
  c.header('cache-control', PAGE_CACHE);
  const messages = pageMessages(c);
  const t = messages.events;
  const pageMeta = { ...meta(c, t.title, t.description, [{ label: t.title, kind: 'event' as const }]), noindex: true };
  if (viewer === null) {
    return c.html(
      renderHTML(
        Layout({
          meta: pageMeta,
          children: html`${PageHeader({ title: t.title, kind: 'event', children: html`${t.signedOutLead}` })}${Card({
            title: messages.settings.signIn,
            children: html`<button type="button" class="btn" data-account-action="open-sign-in">
              ${messages.account.signIn}
            </button>`,
          })}`,
        }),
      ),
    );
  }
  const events = await listEventsOf(openDatabase(c.env.DB), viewer.userId);
  return c.html(
    renderHTML(
      Layout({
        meta: pageMeta,
        children: html`${PageHeader({ title: t.title, kind: 'event', children: html`${t.lead}` })}${Card({
          title: t.yours,
          description: t.yoursLead,
          children: EventRows({ events, now: Date.now() }, messages),
        })}${Card({
          title: t.createTitle,
          description: viewer.anonymous ? t.guestCannotCreate : t.createLead,
          children: viewer.anonymous ? null : EventForm({ ruleset: displayRuleset(c) }, messages),
        })}`,
      }),
    ),
  );
}

function Ranking(props: { event: EventDetail }, messages: Messages) {
  const t = messages.events;
  const { event } = props;
  if (event.ranking.length === 0) return html`<p class="text-muted-foreground text-sm">${t.noPlayers}</p>`;
  return TableCard({
    children: html`<thead>
        <tr>
          <th class="w-12">#</th>
          <th>${t.player}</th>
          <th class="text-end">${t.total}</th>
          ${event.charts.map((_, index) => html`<th class="text-end" title=${event.charts[index]!.title ?? nothing}>${index + 1}</th>`)}
        </tr>
      </thead>
      <tbody>
        ${event.ranking.map(
          (row) =>
            html`<tr>
              <td class="tabular-nums">${row.rank}</td>
              <td>
                <a class="flex min-w-0 items-center gap-2 hover:underline" href=${playerHref(row.handle)}
                  >${Avatar({ src: row.avatarUrl, size: 24 })}<span class="min-w-0 truncate">${row.displayName}</span
                  >${row.anonymous ? Tag({ children: html`${messages.lists.anonymous}` }) : null}</a
                >
              </td>
              <td class="text-end font-medium tabular-nums">
                ${row.totalEX}<span class="text-muted-foreground ms-1 text-xs font-normal"
                  >${event.maxEX > 0 ? `${((row.totalEX / event.maxEX) * 100).toFixed(2)}%` : ''}</span
                >
              </td>
              ${row.charts.map(
                (cell) =>
                  html`<td class="text-end tabular-nums">
                    ${
                      cell === null
                        ? html`<span class="text-muted-foreground">—</span>`
                        : html`<a class="hover:underline" href=${scoreHref(cell.scoreId)}>${cell.exScore}</a>`
                    }
                  </td>`,
              )}
            </tr>`,
        )}
      </tbody>`,
  });
}

/**
 * An event: its period and ruleset, its charts, the button that joins or leaves, and the ranking of the players who
 * joined. Whoever has the link can open it; it stays out of search engines.
 */
export async function eventPage(c: PageContext<'/events/:id'>) {
  const db = openDatabase(c.env.DB);
  const event = await loadEvent(db, c.req.param('id'));
  if (event === undefined) return notFound(c, 'event');
  const viewer = c.get('viewer');
  const relation =
    viewer === null ? { owner: false, joined: false } : await loadEventRelation(db, event.id, viewer.userId);
  c.header('cache-control', PAGE_CACHE);
  const messages = pageMessages(c);
  const t = messages.events;
  const phase = eventPhase(event, Date.now());
  const action = (name: string, label: string, variant?: string) =>
    html`<button
      type="button"
      class="btn"
      data-size="sm"
      data-variant=${variant ?? nothing}
      data-account-action=${name}
      data-event-id=${event.id}
    >
      ${label}
    </button>`;
  return c.html(
    renderHTML(
      Layout({
        meta: {
          ...meta(c, event.title, t.eventDescription(event.title), [
            { label: t.title, href: '/events', kind: 'event' },
            { label: event.title },
          ]),
          noindex: true,
        },
        children: html`${PageHeader({
            kind: 'event',
            title: html`${event.title}`,
            children: html`${PhaseTag(phase, messages)} ${RULESET_LABELS[event.ruleset] ?? event.ruleset} ·
              ${Period(event)} ·
              <a class="hover:underline" href=${playerHref(event.owner.handle)}>${event.owner.displayName}</a>`,
          })}${event.description.length > 0 ? html`<p class="text-sm whitespace-pre-line">${event.description}</p>` : null}
          <p class="text-muted-foreground text-sm">${t.rules(RULESET_LABELS[event.ruleset] ?? event.ruleset)}</p>
          <div class="flex flex-wrap items-center gap-2">
            ${
              viewer === null
                ? html`<button type="button" class="btn" data-size="sm" data-account-action="open-sign-in">
                    ${t.signInToJoin}
                  </button>`
                : relation.joined
                  ? action('leave-event', t.leave, 'outline')
                  : phase !== 'closed'
                    ? action('join-event', t.join)
                    : null
            }${relation.owner ? action('delete-event', t.delete, 'outline') : null}
            <be-music-status class="text-destructive text-sm" data-event-status role="status" hidden></be-music-status>
          </div>
          <section class="space-y-3" aria-labelledby="event-charts">
            ${SectionHeading({ id: 'event-charts', children: html`${t.charts}` })}
            <ol class="list-decimal space-y-1 ps-6 text-sm">
              ${event.charts.map(
                (entry) =>
                  html`<li>
                    <a class="hover:underline" href=${chartHref(entry.chartFingerprint)}
                      >${entry.title ?? entry.chartFingerprint}</a
                    ><span class="text-muted-foreground ms-2 text-xs">${entry.artist ?? ''}</span>
                  </li>`,
              )}
            </ol>
          </section>
          <section class="space-y-3" aria-labelledby="event-ranking">
            ${SectionHeading({
              id: 'event-ranking',
              note: t.players(event.entryCount),
              children: html`${t.ranking}`,
            })}${Ranking({ event }, messages)}
          </section>`,
      }),
    ),
  );
}
