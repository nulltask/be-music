import { unzipSync, zipSync, type Zippable } from 'fflate';
import { html, nothing, render } from 'lit';
import { messages } from './messages.ts';
import { renewInFrame, sendWithRenewal, sharedRenewal, SIGN_IN_AGAIN_PATH } from './session.ts';
import {
  bytesInParts,
  packagePathOf,
  partRange,
  planSends,
  planUploads,
  UNSUPPORTED_ARCHIVES,
  type ExistingUpload,
  type UploadStep,
} from './upload-plan.ts';

/** A ZIP is read whole in the page; a larger one is extracted by the author and picked as a folder. */
const MAX_ZIP_BYTES = 512 * 1024 * 1024;
const SEND_ATTEMPTS = 4;
/** Requests in flight at once: bundles of small files, and large files that each send their parts in turn. */
const CONCURRENT_SENDS = 4;
/** How long to wait after the Registry's rate limit (a minute's window) refused a request. */
const RATE_LIMITED_WAIT_MS = 15_000;

interface PackageFile {
  path: string;
  file: Blob;
}

type FileState = 'waiting' | 'sending' | 'done' | 'failed';

interface FileProgress {
  path: string;
  size: number;
  sent: number;
  state: FileState;
  error?: string;
}

interface UploadState {
  files: FileProgress[];
  running: boolean;
  notice?: string;
  error?: string;
  /** The session ended and could not be renewed: the upload waits for the author to sign in again. */
  signedOut?: boolean;
  committing: boolean;
}

class RequestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const renewSession = sharedRenewal(renewInFrame);

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await sendWithRenewal(() => fetch(path, { credentials: 'same-origin', ...init }), renewSession);
  if (!response.ok) {
    const problem = (await response.json().catch(() => ({}))) as { detail?: string };
    throw new RequestError(response.status, problem.detail ?? `HTTP ${response.status}`);
  }
  return response;
}

const postJSON = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  call(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID(), ...headers },
    body: JSON.stringify(body),
  });

/** Every file under a dropped folder: `readEntries` answers in batches until it returns none. */
async function walkEntry(entry: FileSystemEntry, prefix: string, out: PackageFile[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    out.push({ path: `${prefix}${entry.name}`, file });
    return;
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) return;
    for (const child of batch) await walkEntry(child, `${prefix}${entry.name}/`, out);
  }
}

/** The files of a ZIP, without folders and the macOS resource forks archivers add. */
async function unzipFile(file: File): Promise<PackageFile[]> {
  if (file.size > MAX_ZIP_BYTES) throw new Error(messages().zipTooLarge);
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (entry) => !entry.name.endsWith('/') && !entry.name.startsWith('__MACOSX/'),
  });
  return Object.entries(entries).map(([path, bytes]) => ({ path: packagePathOf(path, path), file: new Blob([bytes]) }));
}

/** The package's files from a pick or a drop: a single ZIP is opened, other archives are refused. */
async function packageFiles(files: readonly PackageFile[]): Promise<PackageFile[]> {
  const archive = files.find((entry) => UNSUPPORTED_ARCHIVES.test(entry.path));
  if (archive !== undefined) throw new Error(messages().unsupportedArchive(archive.path));
  if (files.length === 1 && /\.zip$/i.test(files[0]!.path)) return unzipFile(files[0]!.file as File);
  return files.filter((entry) => !/(^|\/)\.DS_Store$/.test(entry.path));
}

export function mountUpload(root: HTMLElement): void {
  const draftId = root.dataset['draftId']!;
  const status = root.querySelector<HTMLElement>('[data-upload-status]')!;
  let picked: PackageFile[] = [];
  let controller: AbortController | undefined;
  const state: UploadState = { files: [], running: false, committing: false };

  const update = () =>
    render(
      statusView(state, { pause: () => controller?.abort(), start: () => void start(), commit: () => void commit() }),
      status,
    );

  /**
   * `send` until it succeeds: a refused request (4xx) will be refused again, but a lost connection, a 5xx or the rate
   * limit (429) is worth another try.
   */
  async function retrying<T>(send: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await send();
      } catch (error) {
        const status = error instanceof RequestError ? error.status : undefined;
        const retryable = status === undefined || status >= 500 || status === 429;
        if (controller?.signal.aborted || !retryable || attempt >= SEND_ATTEMPTS) throw error;
        await new Promise((resolve) => setTimeout(resolve, status === 429 ? RATE_LIMITED_WAIT_MS : 500 * 2 ** attempt));
      }
    }
  }

  async function sendPart(sessionId: string, file: Blob, partSize: number, number: number, progress: FileProgress) {
    const { start, end } = partRange(file.size, partSize, number);
    await retrying(() =>
      call(`/v1/uploads/${sessionId}/parts/${number}`, {
        method: 'PUT',
        body: file.slice(start, end),
        signal: controller?.signal,
      }),
    );
    progress.sent += end - start;
    update();
  }

  /** Small files in one request: a ZIP of stored entries, which the Registry completes file by file. */
  async function sendBundle(indices: readonly number[]) {
    const files = indices.map((index) => ({ entry: picked[index]!, progress: state.files[index]! }));
    for (const { progress } of files) progress.state = 'sending';
    update();
    const zip: Zippable = {};
    for (const { entry } of files) zip[entry.path] = [new Uint8Array(await entry.file.arrayBuffer()), { level: 0 }];
    const body = zipSync(zip);
    await retrying(() =>
      call(`/v1/drafts/${draftId}/upload-bundles`, {
        method: 'POST',
        headers: { 'content-type': 'application/zip' },
        body,
        signal: controller?.signal,
      }),
    );
    for (const { progress } of files) {
      progress.sent = progress.size;
      progress.state = 'done';
    }
  }

  async function sendFile(step: UploadStep, entry: PackageFile, progress: FileProgress) {
    if (step.kind === 'skip') {
      progress.sent = progress.size;
      progress.state = 'done';
      return;
    }
    progress.state = 'sending';
    update();
    let sessionId: string;
    let parts: number[];
    let partSize: number;
    if (step.kind === 'resume') {
      const session = (await (await call(`/v1/uploads/${step.sessionId}`)).json()) as { partSize: number };
      ({ sessionId, parts } = step);
      partSize = session.partSize;
      progress.sent = progress.size - bytesInParts(entry.file.size, partSize, parts);
    } else {
      const session = (await (
        await postJSON(`/v1/drafts/${draftId}/uploads`, { path: entry.path, size: entry.file.size })
      ).json()) as { id: string; partCount: number; partSize: number };
      sessionId = session.id;
      partSize = session.partSize;
      parts = Array.from({ length: session.partCount }, (_, index) => index + 1);
    }
    for (const number of parts) await sendPart(sessionId, entry.file, partSize, number, progress);
    await call(`/v1/uploads/${sessionId}/complete`, {
      method: 'POST',
      headers: { 'idempotency-key': `complete-${sessionId}` },
    });
    progress.sent = progress.size;
    progress.state = 'done';
  }

  async function start() {
    if (state.running || picked.length === 0) return;
    controller = new AbortController();
    state.running = true;
    state.error = undefined;
    state.signedOut = false;
    update();
    try {
      const existing = (await (await call(`/v1/drafts/${draftId}/uploads`)).json()) as { items: ExistingUpload[] };
      const steps = planUploads(
        picked.map((entry) => ({ path: entry.path, size: entry.file.size })),
        existing.items,
        Date.now(),
      );
      steps.forEach((step, index) => {
        if (step.kind !== 'skip') return;
        state.files[index]!.sent = state.files[index]!.size;
        state.files[index]!.state = 'done';
      });
      const { bundles, singles } = planSends(
        steps,
        picked.map((entry) => entry.file.size),
      );
      // Large files first, so their parts go out while the bundles of small files fill the other requests.
      const queue = [
        ...singles.map((index) => ({
          indices: [index],
          send: () => sendFile(steps[index]!, picked[index]!, state.files[index]!),
        })),
        ...bundles.map((indices) => ({ indices, send: () => sendBundle(indices) })),
      ];
      const worker = async () => {
        for (let job = queue.shift(); job !== undefined; job = queue.shift()) {
          try {
            await job.send();
          } catch (error) {
            if (controller?.signal.aborted) return;
            if (error instanceof RequestError && error.status === 401) {
              // Every other request would be refused too: stop, and resume from what was sent once signed in again.
              state.signedOut = true;
              controller?.abort();
              return;
            }
            for (const index of job.indices) {
              state.files[index]!.state = 'failed';
              state.files[index]!.error = error instanceof Error ? error.message : String(error);
            }
          }
          update();
        }
      };
      await Promise.all(Array.from({ length: CONCURRENT_SENDS }, worker));
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) state.signedOut = true;
      else if (!controller.signal.aborted) state.error = error instanceof Error ? error.message : String(error);
    } finally {
      state.running = false;
      for (const file of state.files) if (file.state === 'sending') file.state = 'waiting';
      update();
    }
  }

  async function commit() {
    state.committing = true;
    update();
    try {
      const draft = await call(`/v1/drafts/${draftId}`);
      await call(`/v1/drafts/${draftId}/inventory/commit`, {
        method: 'POST',
        headers: { 'if-match': draft.headers.get('etag') ?? '', 'idempotency-key': crypto.randomUUID() },
      });
      location.reload();
    } catch (error) {
      state.error = error instanceof Error ? error.message : String(error);
      state.committing = false;
      update();
    }
  }

  async function choose(files: readonly PackageFile[]) {
    // The page's own next step (finish, or pick again) gives way to the upload's progress and controls.
    for (const element of root.closest('section')?.querySelectorAll('[data-upload-next]') ?? []) element.remove();
    try {
      picked = await packageFiles(files);
      state.files = picked.map((entry) => ({ path: entry.path, size: entry.file.size, sent: 0, state: 'waiting' }));
      state.error = undefined;
      update();
      await start();
    } catch (error) {
      state.error = error instanceof Error ? error.message : String(error);
      update();
    }
  }

  const fromInput = (input: HTMLInputElement) =>
    choose([...(input.files ?? [])].map((file) => ({ path: packagePathOf(file.name, file.webkitRelativePath), file })));

  for (const input of root.querySelectorAll<HTMLInputElement>('input[type=file]')) {
    input.addEventListener('change', () => void fromInput(input));
  }
  // Folder selection where the browser has it (section 3.2); elsewhere its button is hidden.
  if (!('webkitdirectory' in document.createElement('input'))) {
    root.querySelector('input[data-folder]')?.closest('label')?.setAttribute('hidden', '');
  }
  const zone = root.querySelector<HTMLElement>('[data-drop-zone]');
  zone?.addEventListener('dragover', (event) => event.preventDefault());
  zone?.addEventListener('drop', (event) => {
    event.preventDefault();
    const items = [...(event.dataTransfer?.items ?? [])];
    const entries = items.map((item) => item.webkitGetAsEntry?.()).filter((entry) => entry != null);
    void (async () => {
      if (entries.length === 0) {
        await choose([...(event.dataTransfer?.files ?? [])].map((file) => ({ path: file.name, file })));
        return;
      }
      const out: PackageFile[] = [];
      for (const entry of entries) await walkEntry(entry, '', out);
      await choose(out);
    })();
  });
}

interface StatusActions {
  pause: () => void;
  start: () => void;
  commit: () => void;
}

/** The upload's progress and controls, rendered by Lit into the section's empty status root. */
function statusView(state: UploadState, actions: StatusActions) {
  const t = messages();
  const total = state.files.reduce((sum, file) => sum + file.size, 0);
  const sent = state.files.reduce((sum, file) => sum + file.sent, 0);
  const failed = state.files.filter((file) => file.state === 'failed').length;
  const done = state.files.length > 0 && state.files.every((file) => file.state === 'done');
  return html`
    ${state.error === undefined ? nothing : html`<p class="text-destructive text-sm" role="alert">${state.error}</p>`}
    ${
      state.signedOut
        ? html`<p class="text-destructive text-sm" role="alert">
            ${t.signedOut}
            <a href=${SIGN_IN_AGAIN_PATH} target="_blank" rel="noopener">${t.signInAgain}</a>
          </p>`
        : nothing
    }
    ${
      state.files.length === 0
        ? nothing
        : html`<div class="grid gap-2">
            <progress class="w-full" max=${Math.max(total, 1)} value=${sent}></progress>
            <p class="text-muted-foreground text-sm" aria-live="polite">
              ${t.progress(state.files.filter((file) => file.state === 'done').length, state.files.length, sent, total)}
            </p>
            <div class="flex flex-wrap gap-2">
              ${
                state.running
                  ? html`<button
                      class="btn"
                      data-variant="outline"
                      data-size="sm"
                      type="button"
                      @click=${actions.pause}
                    >
                      ${t.pause}
                    </button>`
                  : done
                    ? html`<button
                        class="btn"
                        data-size="sm"
                        type="button"
                        ?disabled=${state.committing}
                        @click=${actions.commit}
                      >
                        ${t.commit}
                      </button>`
                    : html`<button class="btn" data-size="sm" type="button" @click=${actions.start}>
                        ${failed > 0 ? t.retry(failed) : t.resume}
                      </button>`
              }
            </div>
            <ul class="text-sm grid gap-1">
              ${state.files
                .filter((file) => file.state !== 'done')
                .slice(0, 50)
                .map(
                  (file) =>
                    html`<li>
                      <code>${file.path}</code> — ${t.fileState[file.state]}
                      ${file.error === undefined ? nothing : html`<span class="text-destructive">${file.error}</span>`}
                    </li>`,
                )}
            </ul>
          </div>`
    }
  `;
}
