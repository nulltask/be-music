const PROGRESS_KEY = 'registry-job-progress';

/** A job page reloads while it runs. An updated bar starts at the width shown on the previous page. */
export function animateJobProgress(root: ParentNode): void {
  const job = root.querySelector<HTMLElement>('[data-job-id][data-job-progress]');
  if (job === null) return;
  const fill = job.querySelector<HTMLElement>('.progress > span');
  if (fill === null) return;
  const width = Number.parseFloat(fill.style.width);
  if (!Number.isFinite(width)) return;
  const id = `${job.dataset['jobId']}:${job.dataset['jobProgress']}`;
  let previous = 0;
  try {
    const stored = JSON.parse(sessionStorage.getItem(PROGRESS_KEY) ?? 'null') as {
      id: string;
      width: number;
    } | null;
    if (stored?.id === id && Number.isFinite(stored.width)) previous = Math.max(0, Math.min(100, stored.width));
    sessionStorage.setItem(PROGRESS_KEY, JSON.stringify({ id, width }));
  } catch {
    // The bar still shows its current width if browser storage is unavailable.
    return;
  }
  if (width === previous || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  fill.animate([{ width: `${previous}%` }, { width: `${width}%` }], { duration: 240, easing: 'ease' });
}
