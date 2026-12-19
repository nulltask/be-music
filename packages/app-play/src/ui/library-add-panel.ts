import { html, nothing, render } from 'lit';
import { onPlayerLangChange, playerLang } from '../player-copy.ts';
import type { RegistryChartRef } from '../services/registry-folders.ts';
import { mountAuxiliaryPanel } from './auxiliary-dock.ts';
import './collapsible-panel.ts';

const TEXT = {
  en: {
    heading: 'Add to library',
    lead: (title: string) =>
      `${title} is not in your library: you tried it, or the Registry offers it. Add it to keep it on every device.`,
    add: 'Add to library',
    otherRelease: 'Pick another release',
  },
  ja: {
    heading: 'ライブラリに追加',
    lead: (title: string) =>
      `${title} はライブラリに入っていません（試遊した譜面か、Registry が紹介している譜面です）。追加すると、どの端末でも選曲画面に並びます。`,
    add: 'ライブラリに追加',
    otherRelease: '別のリリースを選ぶ',
  },
};

/** A chart the panel offers to add: the Registry chart and the title it shows. */
export interface LibraryAddOffer {
  readonly ref: RegistryChartRef;
  readonly title: string;
  /** Picks another of the releases that deliver the chart, for a difficulty table's chart several do. */
  readonly pickRelease?: () => void;
}

/**
 * The select screen's offer to add the chart under the cursor to the library (select-library spec §6.4): a panel in the
 * auxiliary dock, shown only while the cursor is on a chart of this player's Registry that the library does not hold
 * (`addableRegistryChart`). Its button opens the add dialog for that chart, which asks before anything changes.
 */
export function createLibraryAddPanel(add: (ref: RegistryChartRef) => void, fallback?: HTMLElement) {
  const card = document.createElement('aside');
  card.id = 'library-add';
  card.className = 'library-add';
  card.hidden = true;
  mountAuxiliaryPanel(card, 'library-add', fallback);
  let offer: LibraryAddOffer | undefined;
  let expanded = false;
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
            .open=${expanded}
            @panel-toggle=${(event: CustomEvent<{ open: boolean }>) => {
              expanded = event.detail.open;
            }}
          >
            <p>${t.lead(shown.title)}</p>
            <button type="button" class="btn" @click=${() => add(shown.ref)}>${t.add}</button>
            ${
              shown.pickRelease === undefined
                ? nothing
                : html`<button type="button" class="btn" data-variant="outline" @click=${shown.pickRelease}>
                    ${t.otherRelease}
                  </button>`
            }
          </be-music-collapsible-panel>`,
      card,
    );
  }
  onPlayerLangChange(update);
  return {
    /** Offers `next`, or takes the panel down with `undefined`. */
    show(next?: LibraryAddOffer): void {
      const shown =
        next?.ref.chartId === offer?.ref.chartId &&
        next?.title === offer?.title &&
        (next?.pickRelease === undefined) === (offer?.pickRelease === undefined);
      offer = next;
      if (shown) return;
      update();
    },
  };
}
