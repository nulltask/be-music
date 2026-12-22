import { html, nothing, render } from 'lit';
import { onPlayerLangChange, playerLang } from '../player-copy.ts';
import type { LibraryMembership } from '../services/library-membership.ts';
import type { RegistryExplore } from '../services/registry-offer.ts';
import type { RegistryChartRef } from '../services/registry-folders.ts';
import { mountAuxiliaryPanel } from './auxiliary-dock.ts';
import './collapsible-panel.ts';

const TEXT = {
  en: {
    manage: 'Library',
    exclude: 'Hide chart from Library and Level',
    hideTrack: 'Hide track',
    hideDetail: 'Individually added charts stay visible.',
    showTrack: 'Restore track',
    showDetail: 'Individually hidden charts stay hidden.',
    pending: 'Library changes have not synced yet.',
    include: 'Show in Library and Level',
    heading: 'Add to library',
    lead: (title: string) =>
      `${title} is not in your library: you tried it, or the Registry offers it. Add it to keep it on every device.`,
    add: 'Add to library',
    hide: 'Not interested · Hide from new releases',
    restore: 'Show in new releases again',
    otherRelease: 'Pick another release',
  },
  ja: {
    manage: 'ライブラリ',
    exclude: '譜面をライブラリとレベル別から隠す',
    hideTrack: '曲全体を隠す',
    hideDetail: '個別に追加した譜面は表示されます。',
    showTrack: '曲全体を戻す',
    showDetail: '個別に隠した譜面は非表示のままです。',
    pending: 'ライブラリの変更は未同期です。',
    include: 'ライブラリとレベル別に戻す',
    heading: 'ライブラリに追加',
    lead: (title: string) =>
      `${title} はライブラリに入っていません（試遊した譜面か、Registry が紹介している譜面です）。追加すると、どの端末でも選曲画面に並びます。`,
    add: 'ライブラリに追加',
    hide: '興味なし（新着から隠す）',
    restore: '新着に戻す',
    otherRelease: '別のリリースを選ぶ',
  },
};

/** A chart the panel offers to add: the Registry chart and the title it shows. */
export interface LibraryAddOffer {
  readonly membership?: LibraryMembership;
  readonly id: string;
  readonly explore: Pick<RegistryExplore, 'isHidden' | 'setHidden' | 'onPreferencesChange'>;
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
  let stopMembership: (() => void) | undefined;
  let unsubscribe: (() => void) | undefined;
  function update(): void {
    const t = TEXT[playerLang() === 'ja' ? 'ja' : 'en'];
    card.hidden = offer === undefined;
    const heading = offer?.membership ? t.manage : t.heading;
    card.setAttribute('aria-label', heading);
    const shown = offer;
    render(
      shown === undefined
        ? nothing
        : html`<be-music-collapsible-panel
            position="dock"
            .heading=${heading}
            .open=${expanded}
            @panel-toggle=${(event: CustomEvent<{ open: boolean }>) => {
              expanded = event.detail.open;
            }}
          >
            ${
              shown.membership
                ? html`<p>${shown.title}</p>
                    <button
                      type="button"
                      class="btn"
                      @click=${() => {
                        const membership = shown.membership!;
                        membership.setExcluded(shown.id, !membership.isExcluded(shown.id));
                        update();
                      }}
                    >
                      ${shown.membership.isExcluded(shown.id) ? t.include : t.exclude}
                    </button>
                    <button
                      type="button"
                      class="btn"
                      data-variant="outline"
                      @click=${() => {
                        const membership = shown.membership!;
                        membership.setTrackExcluded(shown.id, !membership.trackExcluded(shown.id));
                      }}
                    >
                      ${shown.membership.trackExcluded(shown.id) ? t.showTrack : t.hideTrack}
                    </button>
                    <p>${shown.membership.trackExcluded(shown.id) ? t.showDetail : t.hideDetail}</p>
                    ${shown.membership.pending ? html`<p role="status">${t.pending}</p>` : nothing}`
                : html`<p>${t.lead(shown.title)}</p>
                    <button type="button" class="btn" @click=${() => add(shown.ref)}>${t.add}</button>
                    <button
                      type="button"
                      class="btn"
                      data-variant="outline"
                      @click=${() => {
                        shown.explore.setHidden(shown.id, !shown.explore.isHidden(shown.id));
                      }}
                    >
                      ${shown.explore.isHidden(shown.id) ? t.restore : t.hide}
                    </button> `
            }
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
        next?.membership === offer?.membership &&
        next?.id === offer?.id &&
        next?.title === offer?.title &&
        (next?.pickRelease === undefined) === (offer?.pickRelease === undefined);
      if (next?.membership !== offer?.membership) {
        stopMembership?.();
        stopMembership = next?.membership?.onChange(update);
      }
      if (next?.explore !== offer?.explore) {
        unsubscribe?.();
        unsubscribe = next?.explore.onPreferencesChange(update);
      }
      offer = next;
      if (shown) return;
      update();
    },
  };
}
