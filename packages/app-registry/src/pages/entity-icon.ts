import { html, unsafeHTML, type TemplateResult } from '@be-music/service-web-theme/server';
import { Library, ListMusic, Music, Table2, UserRound, UsersRound } from 'lucide-static';

/**
 * Icons that tell the Registry's kinds of thing apart wherever one is named or linked: an Artist, a Team, a track, a
 * Compilation, a Course and a difficulty table. Each kind keeps one Lucide icon and one colour, as the Scoreboard's
 * entities do (`EntityIcon` in app-scoreboard). The SVGs are inlined: no font to load, drawn at the text's size.
 */
export type EntityKind = 'artist' | 'team' | 'track' | 'compilation' | 'course' | 'table';

const ENTITIES: Readonly<Record<EntityKind, { svg: string; color: string }>> = {
  artist: { svg: UserRound, color: 'text-violet-600 dark:text-violet-400' },
  team: { svg: UsersRound, color: 'text-fuchsia-600 dark:text-fuchsia-400' },
  track: { svg: Music, color: 'text-sky-600 dark:text-sky-400' },
  compilation: { svg: Library, color: 'text-amber-600 dark:text-amber-400' },
  course: { svg: ListMusic, color: 'text-rose-600 dark:text-rose-400' },
  table: { svg: Table2, color: 'text-emerald-600 dark:text-emerald-400' },
};

/** An entity's icon in its colour, as tall as the text beside it. Decorative: that text names the entity. */
export function entityIcon(kind: EntityKind): TemplateResult {
  const entity = ENTITIES[kind];
  return html`<span
    class=${`inline-flex shrink-0 [&>svg]:size-[1em] ${entity.color}`}
    aria-hidden="true"
    data-entity=${kind}
    >${unsafeHTML(entity.svg.trim())}</span
  >`;
}

/** A name with its kind's icon before it, kept on one line with the icon. */
export function entityLabel(kind: EntityKind, name: unknown): TemplateResult {
  return html`<span class="inline-flex items-center gap-1.5">${entityIcon(kind)}<span>${name}</span></span>`;
}

/** A link to an entity's page: its kind's icon, then its name. */
export function entityLink(kind: EntityKind, href: string, name: unknown): TemplateResult {
  return html`<a class="inline-flex max-w-full min-w-0 items-center gap-1.5 align-bottom" href=${href}
    >${entityIcon(kind)}<span class="truncate">${name}</span></a
  >`;
}
