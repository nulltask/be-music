import { estimateBGADownloadBytes, playSampleRemoteBytes, type BrowserAssetSource } from '@be-music/player-browser';
import { resolveChart } from '@be-music/chart-model';
import { controlDialog } from './dialog-gamepad.ts';
import { html, render, nothing } from 'lit';
import {
  canStartChart,
  resolveLibraryChartKeyMode,
  resolveListedChart,
  type LibraryChart,
  type LibraryCourse,
} from '@be-music/player-scene-model';
import { describeChartUnavailability } from '@be-music/player-skin-sdk';
import { playerLang } from '../player-copy.ts';
import { releaseFolderOf } from '../services/registry-folders.ts';

// Match the course filter's length estimate. Never resolve a remote placeholder to estimate its length.
function stageDuration(chart: LibraryChart, remote: boolean): number | undefined {
  let ms = chart.catalogStats?.durationMs;
  if (ms === undefined && !remote && canStartChart(chart)) {
    const resolved = resolveChart(resolveListedChart(chart.chart));
    const last = resolved.sortedEvents.at(-1);
    if (last) ms = resolved.timing.eventToSeconds(last) * 1000;
  }
  return ms !== undefined && Number.isFinite(ms) && ms > 0 ? ms : undefined;
}

function clockTime(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

/** Confirm the lineup before starting a fixed course on the built-in screen. */
export function reviewCourse(
  course: LibraryCourse,
  sources: readonly BrowserAssetSource[] = [],
): boolean | Promise<boolean> {
  if (course.random || course.randomMix || course.newCourse) return true;
  const lang = playerLang();
  const ja = lang === 'ja';
  const fetching = !!course.registryReleases?.length && !course.playable;
  const modes: string[] = [];
  let totalMs = 0;
  let blocked = false;
  const rows = course.stages.map(({ title, chart }) => {
    if (!chart) {
      totalMs = NaN;
      modes.push('?');
      if (!fetching) blocked = true;
      return html`<li>
        ${title} · ${fetching ? (ja ? 'Registry から取得' : 'Fetch from Registry') : ja ? '譜面なし' : 'Missing'}
      </li>`;
    }
    const mode = resolveLibraryChartKeyMode(chart);
    modes.push(mode + 'K');
    const source = chart.bemuseServer
      ? 'Bemuse'
      : chart.id.startsWith('registry:') || releaseFolderOf(chart)
        ? 'Registry'
        : undefined;
    const duration = stageDuration(chart, source !== undefined);
    totalMs += duration ?? NaN;
    const assets = sources.find((item) => item.id === chart.sourceId);
    const media =
      assets && canStartChart(chart) ? { chart: chart.chart, source: assets, chartPath: chart.chartPath } : undefined;
    const audioBytes = media ? playSampleRemoteBytes(media) : 0;
    const bgaBytes = media && source ? estimateBGADownloadBytes(media) : 0;
    const level = chart.playLevel;
    const notes = chart.catalogStats?.noteCount ?? chart.totalNotes;
    const reason = describeChartUnavailability(chart, lang);
    blocked ||= !canStartChart(chart);
    const details = [
      title,
      mode + 'K',
      source ?? (ja ? 'ローカル' : 'Local'),
      ...(level !== undefined && level !== '' ? ['Lv. ' + level] : []),
      ...(notes > 0 ? [notes + (ja ? ' ノーツ' : ' notes')] : []),
      ...(duration === undefined ? [] : [clockTime(duration)]),
      ...(audioBytes > 0
        ? [(ja ? '音声取得の目安 ' : 'Estimated audio download ') + Math.ceil(audioBytes / 1024) + ' KiB']
        : []),
      ...(bgaBytes > 0
        ? [(ja ? 'BGA 有効時の取得目安 ' : 'Estimated BGA download if enabled ') + Math.ceil(bgaBytes / 1024) + ' KiB']
        : []),
      ...(reason ? [reason] : []),
    ];
    return html`<li>${details.join(' · ')}</li>`;
  });
  const mixed = new Set(modes.filter((mode) => mode !== '?')).size > 1;
  const { name, kind, constraints } = course.definition;
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog course-start-dialog';
  dialog.setAttribute('aria-labelledby', 'course-start-name');
  document.body.append(dialog);
  return new Promise<boolean>((resolve) => {
    dialog.addEventListener(
      'close',
      () => {
        dialog.remove();
        resolve(dialog.returnValue === 'start' && !blocked);
      },
      { once: true },
    );
    dialog.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.repeat && event.key === 'Enter') event.preventDefault();
    });
    render(
      html`<form method="dialog">
        <header><h2 id="course-start-name">${name}</h2></header>
        <section class="grid gap-3">
          <p>${[kind.toUpperCase(), ...constraints].join(' · ')}</p>
          ${Number.isFinite(totalMs) && totalMs > 0 ? html`<p>${ja ? '演奏時間の目安' : 'Estimated playing time'} · ${clockTime(totalMs)}</p>` : nothing}
          <ol class="list-decimal pl-6">
            ${rows}
          </ol>
          ${mixed ? html`<p>${ja ? 'ステージによってキー数が変わります。' : 'The key count changes between stages.'} ${modes.join(' → ')}</p>` : nothing}
        </section>
        <footer>
          ${blocked ? nothing : html`<button class="btn" value="start" type="submit">${fetching ? (ja ? '譜面を取得' : 'Fetch charts') : ja ? '開始' : 'Start'}</button>`}
          <button class="btn" data-variant="outline" type="submit" value="back">${ja ? '戻る' : 'Back'}</button>
        </footer>
      </form>`,
      dialog,
    );
    dialog.showModal();
    controlDialog(
      dialog,
      () => dialog.close(blocked ? 'back' : 'start'),
      () => dialog.close('back'),
    );
  });
}
