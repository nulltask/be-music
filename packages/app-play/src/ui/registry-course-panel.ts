import { html, nothing, render } from 'lit';
import { onPlayerLangChange, playerLang } from '../player-copy.ts';
import type { RegistryCourseOffer } from '../services/registry-courses.ts';
import { mountAuxiliaryPanel } from './auxiliary-dock.ts';
import './collapsible-panel.ts';

const TEXT = {
  en: {
    heading: 'Registry course',
    kept: (name: string, revision: number) => `${name}: revision ${revision} is kept in your library.`,
    newer: (revision: number) =>
      `Revision ${revision} is on the Registry. Records are kept per revision, so updating starts its own records and ranking.`,
    update: (revision: number) => `Update to revision ${revision}`,
    remove: 'Remove from library',
  },
  ja: {
    heading: 'Registry のコース',
    kept: (name: string, revision: number) => `${name}：ライブラリには版 ${revision} が入っています。`,
    newer: (revision: number) =>
      `Registry には版 ${revision} があります。記録は版ごとに分かれるため、更新すると新しい版の記録とランキングになります。`,
    update: (revision: number) => `版 ${revision} に更新`,
    remove: 'ライブラリから外す',
  },
};

/**
 * The select screen's panel for the saved Registry Course under the cursor (select-library spec §7): a panel in the
 * auxiliary dock that says which revision is kept, offers a newer one the Registry has, and removes the Course. Nothing
 * changes until the player presses a button.
 */
export function createRegistryCoursePanel(actions: {
  update: (offer: RegistryCourseOffer) => Promise<void>;
  remove: (offer: RegistryCourseOffer) => Promise<void>;
}) {
  const card = document.createElement('aside');
  card.id = 'registry-course';
  card.className = 'registry-course';
  card.hidden = true;
  mountAuxiliaryPanel(card, 'registry-course');
  let offer: RegistryCourseOffer | undefined;
  let expanded = false;
  let busy = false;
  const run = async (action: (shown: RegistryCourseOffer) => Promise<void>, shown: RegistryCourseOffer) => {
    busy = true;
    update();
    try {
      await action(shown);
    } finally {
      busy = false;
      update();
    }
  };
  function update(): void {
    const t = TEXT[playerLang() === 'ja' ? 'ja' : 'en'];
    card.hidden = offer === undefined;
    card.setAttribute('aria-label', t.heading);
    const shown = offer;
    render(
      shown === undefined
        ? nothing
        : html`<be-music-collapsible-panel
            position="dock"
            .heading=${t.heading}
            .open=${expanded || shown.newer !== undefined}
            @panel-toggle=${(event: CustomEvent<{ open: boolean }>) => {
              expanded = event.detail.open;
            }}
          >
            <p>${t.kept(shown.name, shown.revision)}</p>
            ${shown.newer === undefined ? nothing : html`<p>${t.newer(shown.newer.revision)}</p>`}
            <div class="flex flex-wrap gap-2">
              ${
                shown.newer === undefined
                  ? nothing
                  : html`<button
                      type="button"
                      class="btn"
                      ?disabled=${busy}
                      @click=${() => void run(actions.update, shown)}
                    >
                      ${t.update(shown.newer.revision)}
                    </button>`
              }
              <button
                type="button"
                class="btn"
                data-variant="outline"
                ?disabled=${busy}
                @click=${() => void run(actions.remove, shown)}
              >
                ${t.remove}
              </button>
            </div>
          </be-music-collapsible-panel>`,
      card,
    );
  }
  onPlayerLangChange(update);
  return {
    /** Shows the panel for `next`, or takes it down with `undefined`. */
    show(next?: RegistryCourseOffer): void {
      if (
        next?.courseId === offer?.courseId &&
        next?.revision === offer?.revision &&
        next?.newer?.revision === offer?.newer?.revision
      ) {
        return;
      }
      offer = next;
      update();
    },
  };
}
