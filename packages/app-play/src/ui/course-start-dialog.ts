import { controlDialog } from './dialog-gamepad.ts';
import { html, render, nothing } from 'lit';
import { canStartChart, resolveLibraryChartKeyMode, type LibraryCourse } from '@be-music/player-scene-model';
import { describeChartUnavailability } from '@be-music/player-skin-sdk';
import { playerLang } from '../player-copy.ts';
import { releaseFolderOf } from '../services/registry-folders.ts';

/** Review fixed courses with remote stages or changes of key mode. Local single-mode courses keep their usual start. */
export function reviewCourse(course: LibraryCourse): boolean | Promise<boolean> {
  if (course.random || course.randomMix || course.newCourse) return true;
  const lang = playerLang();
  const ja = lang === 'ja';
  const fetching = !!course.registryReleases?.length && !course.playable;
  const modes: string[] = [];
  let remote = false;
  let blocked = false;
  const rows = course.stages.map(({ title, chart }) => {
    if (!chart) {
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
    remote ||= !!source;
    const reason = describeChartUnavailability(chart, lang);
    blocked ||= !canStartChart(chart);
    return html`<li>${title} · ${mode}K · ${source ?? (ja ? 'ローカル' : 'Local')} ${reason ?? nothing}</li>`;
  });
  const mixed = new Set(modes.filter((mode) => mode !== '?')).size > 1;
  if (!remote && !fetching && !mixed && !blocked) return true;
  const totalMs = course.stages.reduce((sum, { chart }) => {
    const duration = chart?.catalogStats?.durationMs;
    return duration !== undefined && Number.isFinite(duration) && duration > 0 ? sum + duration : NaN;
  }, 0);
  const seconds = Math.ceil(totalMs / 1000);
  const { name, kind, constraints } = course.definition;
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog';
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
    dialog.addEventListener('keydown', (event) => event.stopPropagation());
    render(
      html`<form method="dialog">
        <header><h2 id="course-start-name">${name}</h2></header>
        <section class="grid gap-3">
          <p>${[kind.toUpperCase(), ...constraints].join(' · ')}</p>
          ${Number.isFinite(seconds) && seconds > 0 ? html`<p>${ja ? '演奏時間の目安' : 'Estimated playing time'} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}</p>` : nothing}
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
