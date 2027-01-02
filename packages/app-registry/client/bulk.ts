import { chartFormatOf } from '../src/scan/chart-format.ts';

/** Each chart directory owns its descendants up to the next chart directory. Keep paths relative to that root. */
export function chartFolders<T extends { path: string }>(files: readonly T[]) {
  const roots = new Map<string, T[]>();
  for (const { path } of files) {
    if (chartFormatOf(path) === undefined) continue;
    const prefix = path.slice(0, path.lastIndexOf('/') + 1);
    if (!roots.has(prefix)) roots.set(prefix, []);
  }
  for (const file of files) {
    let end = file.path.lastIndexOf('/');
    for (;;) {
      const group = roots.get(file.path.slice(0, end + 1));
      if (group) {
        group.push({ ...file, path: file.path.slice(end + 1) });
        break;
      }
      if (end <= 0) break;
      end = file.path.lastIndexOf('/', end - 1);
    }
  }
  return Array.from(roots, ([prefix, files]) => ({ folder: prefix.slice(0, -1) || '.', files }));
}

export interface BulkItem<T> {
  folder: string;
  files: T[];
  /** Reads the files of a track inside a ZIP when it is sent; `files` is empty then. */
  open?: () => Promise<T[]>;
  draftId?: string;
  submitted?: boolean;
  /** The files left out of the upload, as no chart names them. */
  unreferenced?: string[];
  error?: string;
  detail?: string;
}

/** Resume the same drafts after a pause or a failure. Completed registrations are never sent twice. */
export async function runBatch<T>(
  items: BulkItem<T>[],
  send: (item: BulkItem<T>) => Promise<'submitted' | 'paused' | { error: string; detail?: string }>,
) {
  for (const item of items) {
    if (item.submitted) continue;
    delete item.error;
    delete item.detail;
    const result = await send(item);
    if (result === 'paused') return 'paused';
    if (result === 'submitted') {
      item.submitted = true;
      item.files = [];
    } else {
      item.error = result.error;
      if (result.detail) item.detail = result.detail;
    }
  }
  return items.some((item) => item.error !== undefined) ? 'failed' : 'done';
}
