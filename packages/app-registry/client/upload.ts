import { chartFolders, runBatch, type BulkItem } from './bulk.ts';
import { Check, Clock, ExternalLink, LoaderCircle, TriangleAlert, Folder, Play, RotateCw, Upload } from 'lucide-static';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { zipSync, type Zippable } from 'fflate';
import { progressTemplate } from '@be-music/service-web-theme/client';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import { html, nothing } from 'lit';
import { problemText } from '../src/http/problem-text.ts';
import { WAITING_RING_CLASS, waitingStatusClass } from '../src/pages/waiting-status.ts';
import { claimProofPrefix } from '../src/drafts/claim-proof.ts';
import { localModifiedAt } from '../src/drafts/modified-time.ts';
import { zipDatingOf } from './upload-dating.ts';
import type { HashRequest, HashResult } from './upload-hash-worker.ts';
import type { UnpackedZIP } from './upload-zip-worker.ts';
import { renderOwned } from './owned.ts';
import { RATE_LIMITED_WAIT_MS, sendWithinLimit } from './rate-limit-wait.ts';
import { protectUpload } from './upload-guard.ts';
import { messages } from './messages.ts';
import { holdRegistrationWhileUploading, isRegistrationForm } from './registration.ts';
import { isDocked, keepUpload, uploadsPending, type LiveUpload } from './upload-dock.ts';
import { renewInFrame, sendWithRenewal, sharedRenewal, SIGN_IN_AGAIN_PATH } from './session.ts';
import {
  bytesInParts,
  claimBatchLength,
  distributionPathOf,
  partRange,
  planClaims,
  planSends,
  planUploads,
  prepareUploadPaths,
  UNSUPPORTED_ARCHIVES,
  uploadProgress,
  type ExistingUpload,
  type UploadStep,
} from './upload-plan.ts';

const uploadIcon = (svg: string) =>
  html`<span class="inline-flex [&>svg]:size-4" aria-hidden="true">${unsafeHTML(svg)}</span>`;

/** A ZIP is read whole in the page; a larger one is extracted by the author and picked as a folder. */
/** A live status with a visual indicator, as the server pages draw it (src/pages/draft-pages.ts). */
const waitingStatus = (message: string, muted = false) =>
  html`<p class=${waitingStatusClass(muted)} role="status">
    <span class=${WAITING_RING_CLASS} aria-hidden="true"></span>
    ${message}
  </p>`;

const MAX_ZIP_BYTES = 512 * 1024 * 1024;
const SEND_ATTEMPTS = 4;
/** Requests in flight at once: bundles of small files, and large files. */
const CONCURRENT_SENDS = 8;
/**
 * Parts of one large file in flight at once. The requests share the page's connection, so this does not add
 * bandwidth; it fills the pause while the Registry stores each part in R2, which leaves the last large file of a
 * BMS alone on the connection otherwise.
 */
const PARTS_IN_FLIGHT = 3;

interface DistributionFile {
  path: string;
  file: Blob;
  /** When the file last changed: a picked file's own date, a ZIP entry's the ZIP's. */
  lastModified?: number;
  /** The file's own date (`ModifiedAt`), which the track's ZIPs give it: a ZIP entry's is the one the ZIP records. */
  modifiedAt?: string;
}

type FileState = 'waiting' | 'checking' | 'packing' | 'sending' | 'done' | 'failed';

interface FileProgress {
  path: string;
  size: number;
  sent: number;
  /** The bytes read into the file's bundle; undefined for a file that is sent on its own. */
  packed?: number;
  state: FileState;
}

interface UploadState {
  files: FileProgress[];
  running: boolean;
  notice?: string;
  /** The files the Registry held already, which were not sent (section 5.1). */
  reused: { files: number; bytes: number };
  error?: ReturnType<typeof uploadFailure>;
  /** The session ended and could not be renewed: the upload waits for the author to sign in again. */
  signedOut?: boolean;
  committing: boolean;
}

class RequestError extends Error {
  readonly status: number;
  /** The problem's code, when the answer carried one. */
  readonly code: string | undefined;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** A refused response as an error the page can show: its code explained in the page's language, or its detail. */
async function requestError(response: Response): Promise<RequestError> {
  const problem = (await response.json().catch(() => ({}))) as { detail?: string; code?: string };
  const locale = document.documentElement.lang === 'ja' ? 'ja' : 'en';
  const explained = problem.code === undefined ? undefined : problemText(locale, problem.code);
  // In English the detail says more than the code's explanation; in Japanese only the explanation is readable.
  const message = locale === 'ja' ? (explained ?? problem.detail) : (problem.detail ?? explained);
  return new RequestError(response.status, message ?? `HTTP ${response.status}`, problem.code);
}

function uploadFailure(cause: unknown): { error: string; detail?: string } {
  const t = messages();
  const message = cause instanceof Error ? cause.message : String(cause);
  if (cause instanceof RequestError) {
    const explanation = cause.code && problemText(document.documentElement.lang === 'ja' ? 'ja' : 'en', cause.code);
    const error =
      explanation || (cause.status === 403 ? t.denied : cause.status >= 500 ? t.serverError : t.registrationFailed);
    const status = `HTTP ${cause.status}`;
    return { error, detail: message === error || message === status ? status : `${status} · ${message}` };
  }
  if (cause instanceof TypeError) return { error: t.networkError, detail: message };
  return { error: message || t.failedUpload };
}

const renewSession = sharedRenewal(renewInFrame);

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await sendWithRenewal(() => fetch(path, { credentials: 'same-origin', ...init }), renewSession);
  if (!response.ok) throw await requestError(response);
  return response;
}

/**
 * `fetch` for a request with a body, reporting how much of the body has gone out: the bytes `fetch` sends cannot be
 * watched, so the request is an `XMLHttpRequest` whose answer is handed back as a `Response`.
 */
function fetchWithProgress(path: string, init: RequestInit, onSent: (fraction: number) => void): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(init.method ?? 'POST', path);
    request.responseType = 'arraybuffer';
    request.withCredentials = true;
    for (const [name, value] of Object.entries((init.headers ?? {}) as Record<string, string>)) {
      request.setRequestHeader(name, value);
    }
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && event.total > 0) onSent(event.loaded / event.total);
    });
    request.addEventListener('load', () => {
      const headers = new Headers();
      for (const line of request
        .getAllResponseHeaders()
        .trim()
        .split(/[\r\n]+/)) {
        const at = line.indexOf(':');
        if (at > 0) headers.append(line.slice(0, at).trim(), line.slice(at + 1).trim());
      }
      // A status that carries no body refuses one, even an empty one.
      const bodiless = request.status === 204 || request.status === 205 || request.status === 304;
      resolve(new Response(bodiless ? null : (request.response as ArrayBuffer), { status: request.status, headers }));
    });
    request.addEventListener('error', () => reject(new TypeError('The request could not be sent.')));
    request.addEventListener('abort', () => reject(new DOMException('The request was stopped.', 'AbortError')));
    const signal = init.signal ?? undefined;
    if (signal?.aborted) {
      reject(new DOMException('The request was stopped.', 'AbortError'));
      return;
    }
    signal?.addEventListener('abort', () => request.abort(), { once: true });
    request.send(init.body as XMLHttpRequestBodyInit);
  });
}

/** `call` for an upload's body: `onSent` hears the fraction of the body that has gone out, as it goes. */
async function callSending(path: string, init: RequestInit, onSent: (fraction: number) => void): Promise<Response> {
  const response = await sendWithRenewal(() => fetchWithProgress(path, init, onSent), renewSession);
  if (!response.ok) throw await requestError(response);
  return response;
}

const postJSON = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  call(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID(), ...headers },
    body: JSON.stringify(body),
  });

/** A file the author picked or dropped, dated so that one changed since its upload is sent again. */
const pickedFile = (path: string, file: File): DistributionFile => {
  const modifiedAt = localModifiedAt(file.lastModified);
  return { path, file, lastModified: file.lastModified, ...(modifiedAt === undefined ? {} : { modifiedAt }) };
};

/** Every file under a dropped folder: `readEntries` answers in batches until it returns none. */
async function walkEntry(entry: FileSystemEntry, prefix: string, out: DistributionFile[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    out.push(pickedFile(`${prefix}${entry.name}`, file));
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
async function unzipFile(file: File): Promise<DistributionFile[]> {
  if (file.size > MAX_ZIP_BYTES) throw new Error(messages().zipTooLarge);
  const worker = new Worker('/assets/upload-zip.js');
  try {
    const result = await new Promise<UnpackedZIP>((resolve, reject) => {
      worker.addEventListener('message', (event: MessageEvent<UnpackedZIP>) => resolve(event.data), { once: true });
      worker.addEventListener('error', (event) => reject(new Error(event.message || messages().zipReadFailed)), {
        once: true,
      });
      worker.addEventListener('messageerror', () => reject(new Error(messages().zipReadFailed)), { once: true });
      worker.postMessage(file);
    });
    if ('error' in result) throw new Error(result.error);
    // An entry is no newer than its archive, so a ZIP changed since the upload sends its files again.
    return result.files.map(([path, entry, modifiedAt]) => ({
      path: distributionPathOf(path, path),
      file: entry,
      lastModified: file.lastModified,
      ...(modifiedAt === undefined ? {} : { modifiedAt }),
    }));
  } finally {
    worker.terminate();
  }
}

/**
 * Commits a draft's uploaded files at its current generation, which queues the scan. Returns why it failed, or
 * nothing; a draft committed already (another tab, or the registration sent with every file in) is not a failure.
 */
async function commitFiles(draftId: string, state: UploadState) {
  try {
    const draft = (await (await call(`/v0/drafts/${draftId}`)).json()) as { generation: number };
    await postJSON(`/v0/drafts/${draftId}/inventory/commit`, {}, { 'if-match': `"${draft.generation}"` });
  } catch (error) {
    if (error instanceof RequestError && error.status === 409) return undefined;
    if (error instanceof RequestError && error.status === 401) state.signedOut = true;
    return uploadFailure(error);
  }
  return undefined;
}

/**
 * The registration form beside the upload: sent in place while `busy()` holds, so the upload goes on, and watched for
 * text the author is typing but has not sent.
 */
function watchRegistration(busy: () => boolean, changed: () => void) {
  let typing = false;
  document.addEventListener('input', (event) => {
    const form = (event.target as Element | null)?.closest('form');
    if (form instanceof HTMLFormElement && isRegistrationForm(form)) typing = true;
  });
  holdRegistrationWhileUploading(document, busy, (saved) => {
    if (saved) typing = false;
    changed();
  });
  return { typing: () => typing };
}

/** The files of a BMS from a pick or a drop: a single ZIP is opened, other archives are refused. */
async function distributionFiles(files: readonly DistributionFile[]): Promise<DistributionFile[]> {
  const archive = files.find((entry) => UNSUPPORTED_ARCHIVES.test(entry.path));
  if (archive !== undefined) throw new Error(messages().unsupportedArchive(archive.path));
  if (files.length > 1 && files.some(({ path }) => /^[^/]+\.zip$/i.test(path))) throw new Error(messages().oneZip);
  if (files.length === 1 && /\.zip$/i.test(files[0]!.path)) return unzipFile(files[0]!.file as File);
  return files.filter((entry) => !/(^|\/)\.DS_Store$/.test(entry.path));
}

/** The same settings submission as a single registration, with track fields left for the scan. */
async function registerFolder(draftId: string, settings: FormData) {
  const path = `/drafts/${draftId}`;
  const draft = (await (await call('/v0' + path)).json()) as { generation: number; state: string };
  // The POST may have succeeded even if the connection broke before its response arrived.
  if (draft.state !== 'UPLOADING') throw new Error(messages().registrationFailed);
  settings.set('generation', String(draft.generation));
  const response = await sendWithRenewal(
    () =>
      fetch(path + '/settings', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: settings,
        credentials: 'same-origin',
      }),
    renewSession,
  );
  if (response.status === 401) throw await requestError(response);
  if (response.status === 204) return;
  const page = new DOMParser().parseFromString(await response.text(), 'text/html');
  throw new Error(page.querySelector('[data-form-error]')?.textContent?.trim() || messages().registrationFailed);
}

/** Bind every request, including retries, to one folder's draft and abort signal. */
interface Transfer {
  draftId: string;
  picked: DistributionFile[];
  controller: AbortController;
  state: UploadState;
  update: () => void;
}

function fileSender({ draftId, picked, controller, state, update }: Transfer) {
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
        if (controller.signal.aborted || !retryable || attempt >= SEND_ATTEMPTS) throw error;
        await new Promise((resolve) => setTimeout(resolve, status === 429 ? RATE_LIMITED_WAIT_MS : 500 * 2 ** attempt));
      }
    }
  }

  /** Sends one part; `onSent` hears how many of its bytes went out, and 0 again when it did not arrive. */
  async function sendPart(
    sessionId: string,
    file: Blob,
    partSize: number,
    number: number,
    onSent: (bytes: number) => void,
  ) {
    const { start, end } = partRange(file.size, partSize, number);
    try {
      await retrying(() =>
        callSending(
          `/v0/uploads/${sessionId}/parts/${number}`,
          { method: 'PUT', body: file.slice(start, end), signal: controller.signal },
          (fraction) => onSent((end - start) * fraction),
        ),
      );
    } catch (error) {
      // What went out of a part that did not arrive is sent again.
      onSent(0);
      throw error;
    }
    onSent(end - start);
  }

  /** Small files in one request: a ZIP of stored entries, which the Registry completes file by file. */
  async function sendBundle(indices: readonly number[]) {
    const files = indices.map((index) => ({ entry: picked[index]!, progress: state.files[index]! }));
    for (const { progress } of files) {
      progress.state = 'packing';
      progress.packed = 0;
      progress.sent = 0;
    }
    update();
    try {
      const zip: Zippable = {};
      for (const { entry, progress } of files) {
        zip[entry.path] = [
          new Uint8Array(await entry.file.arrayBuffer()),
          { level: 0, ...zipDatingOf(entry.modifiedAt) },
        ];
        progress.packed = progress.size;
        update();
      }
      const body = zipSync(zip);
      for (const { progress } of files) progress.state = 'sending';
      update();
      await retrying(() =>
        callSending(
          `/v0/drafts/${draftId}/upload-bundles`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/zip' },
            body,
            signal: controller.signal,
          },
          (fraction) => {
            // The bundle goes out as one body, so its files advance together.
            for (const { progress } of files) progress.sent = progress.size * fraction;
            update();
          },
        ),
      );
    } catch (error) {
      // A bundle arrives whole or not at all: nothing of it counts until it is sent again.
      for (const { progress } of files) {
        progress.packed = 0;
        progress.sent = 0;
      }
      throw error;
    }
    for (const { progress } of files) {
      progress.sent = progress.size;
      progress.state = 'done';
    }
  }

  async function sendFile(step: UploadStep, entry: DistributionFile, progress: FileProgress) {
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
      const session = (await (await call(`/v0/uploads/${step.sessionId}`)).json()) as { partSize: number };
      ({ sessionId, parts } = step);
      partSize = session.partSize;
      progress.sent = progress.size - bytesInParts(entry.file.size, partSize, parts);
    } else {
      const session = (await (
        await postJSON(`/v0/drafts/${draftId}/uploads`, {
          path: entry.path,
          size: entry.file.size,
          ...(entry.modifiedAt === undefined ? {} : { modifiedAt: entry.modifiedAt }),
        })
      ).json()) as { id: string; partCount: number; partSize: number };
      sessionId = session.id;
      partSize = session.partSize;
      parts = Array.from({ length: session.partCount }, (_, index) => index + 1);
    }
    // The parts go out `PARTS_IN_FLIGHT` at a time; the file's progress is what arrived before plus each part's.
    const before = progress.sent;
    const sentOfPart = new Map<number, number>();
    await runWithConcurrency(parts, PARTS_IN_FLIGHT, (number) =>
      sendPart(sessionId, entry.file, partSize, number, (bytes) => {
        sentOfPart.set(number, bytes);
        progress.sent = before + [...sentOfPart.values()].reduce((total, sent) => total + sent, 0);
        update();
      }),
    );
    await call(`/v0/uploads/${sessionId}/complete`, {
      method: 'POST',
      headers: { 'idempotency-key': `complete-${sessionId}` },
    });
    progress.sent = progress.size;
    progress.state = 'done';
  }

  return { retrying, sendBundle, sendFile };
}

/**
 * Claims the files of `indices` (docs/registry-spec.md section 5.1): each is hashed in a worker, with the proof that
 * the page has its bytes, and the Registry answers which it holds already. Those are done without being sent; the
 * others, and any the page could not hash or claim, go to `send`. Only a lost session stops the upload.
 */
async function claimFiles(
  { draftId, picked, controller, state, update }: Transfer,
  retrying: ReturnType<typeof fileSender>['retrying'],
  indices: readonly number[],
  send: (indices: ReadonlySet<number>) => void,
) {
  if (indices.length === 0) return;
  const signal = controller.signal;
  const prefix = claimProofPrefix(draftId);
  const waiting: { index: number; path: string; size: number; sha256: string; proof: string; modifiedAt?: string }[] =
    [];
  let hashed = 0;
  let asking: Promise<void> = Promise.resolve();
  /** Claims the batches that are ready, one request at a time, while the next files are hashed. */
  const ask = (final: boolean) => {
    asking = asking.then(async () => {
      for (let count = claimBatchLength(waiting, final); count > 0; count = claimBatchLength(waiting, final)) {
        const batch = waiting.splice(0, count);
        let taken = new Set<string>();
        let deferred = new Set<string>();
        try {
          const response = await retrying(() =>
            postJSON(`/v0/drafts/${draftId}/upload-claims`, {
              files: batch.map(({ path, size, sha256, proof, modifiedAt }) => ({
                path,
                size,
                sha256,
                proof,
                ...(modifiedAt === undefined ? {} : { modifiedAt }),
              })),
            }),
          );
          const answer = (await response.json()) as { items: { path: string }[]; deferred: string[] };
          taken = new Set(answer.items.map((item) => item.path));
          // A request that got to none of its files would be asked for ever: its files are sent instead.
          if (answer.deferred.length < batch.length) deferred = new Set(answer.deferred);
        } catch (error) {
          if (signal.aborted) return;
          if (error instanceof RequestError && error.status === 401) throw error;
          // Claiming only saves sending: whatever else went wrong, the files are sent.
        }
        const missed = new Set<number>();
        for (const file of batch) {
          const progress = state.files[file.index]!;
          if (taken.has(file.path)) {
            progress.sent = progress.size;
            progress.state = 'done';
            state.reused.files += 1;
            state.reused.bytes += progress.size;
          } else if (deferred.has(file.path)) {
            waiting.unshift(file);
          } else {
            progress.state = 'waiting';
            missed.add(file.index);
          }
        }
        send(missed);
        update();
      }
    });
    // Awaited at the end; a failure meanwhile must not go unhandled.
    asking.catch(() => undefined);
  };
  let worker: Worker;
  try {
    worker = new Worker('/assets/upload-hash.js');
  } catch {
    send(new Set(indices));
    return;
  }
  try {
    await new Promise<void>((resolve, reject) => {
      const failed = () => reject(new Error('The hash worker stopped.'));
      worker.addEventListener('error', failed, { once: true });
      worker.addEventListener('messageerror', failed, { once: true });
      signal.addEventListener('abort', () => resolve(), { once: true });
      worker.addEventListener('message', (event: MessageEvent<HashResult>) => {
        const result = event.data;
        const index = indices[result.id]!;
        hashed += 1;
        if ('error' in result) {
          state.files[index]!.state = 'waiting';
          send(new Set([index]));
        } else {
          const { path, file, modifiedAt } = picked[index]!;
          waiting.push({
            index,
            path,
            size: file.size,
            sha256: result.sha256,
            proof: result.proof,
            ...(modifiedAt === undefined ? {} : { modifiedAt }),
          });
        }
        const next = indices[result.id + 1];
        if (next !== undefined) state.files[next]!.state = 'checking';
        ask(hashed === indices.length);
        update();
        if (hashed === indices.length) resolve();
      });
      state.files[indices[0]!]!.state = 'checking';
      update();
      indices.forEach((index, id) => {
        worker.postMessage({ id, file: picked[index]!.file, prefix } satisfies HashRequest);
      });
    });
  } catch {
    // The worker answers in the order asked: the files it did not get to are sent, those hashed are still claimed.
    const rest = indices.slice(hashed);
    for (const index of rest) state.files[index]!.state = 'waiting';
    send(new Set(rest));
    ask(true);
  } finally {
    worker.terminate();
  }
  await asking;
}

async function transferFiles(transfer: Transfer) {
  const { draftId, picked, controller, state, update } = transfer;
  const { sendFile, sendBundle, retrying } = fileSender(transfer);
  controller.signal.throwIfAborted();
  const uploads = await call(`/v0/drafts/${draftId}/uploads`, { signal: controller.signal });
  const existing = (await uploads.json()) as { items: ExistingUpload[] };
  controller.signal.throwIfAborted();
  const steps = planUploads(
    picked.map((entry) => ({ path: entry.path, size: entry.file.size, lastModified: entry.lastModified })),
    existing.items,
    Date.now(),
  );
  steps.forEach((step, index) => {
    if (step.kind !== 'skip') return;
    state.files[index]!.sent = state.files[index]!.size;
    state.files[index]!.state = 'done';
  });
  const sizes = picked.map((entry) => entry.file.size);
  // The files to claim are hashed first and sent only if the Registry does not hold them; the others go out now.
  const claiming = planClaims(steps, sizes);
  const held = new Set(claiming);
  const queue: { indices: number[]; send: () => Promise<void> }[] = [];
  let filling = claiming.length > 0;
  const wake: (() => void)[] = [];
  const woken = () => {
    for (const resolve of wake.splice(0)) resolve();
  };
  controller.signal.addEventListener('abort', woken, { once: true });
  /** Queues the sends of the files of `indices`: large files first, so their parts go out beside the bundles. */
  const enqueue = (indices: ReadonlySet<number>) => {
    const { bundles, singles } = planSends(steps, sizes, indices);
    queue.push(
      ...singles.map((index) => ({
        indices: [index],
        send: () => sendFile(steps[index]!, picked[index]!, state.files[index]!),
      })),
      ...bundles.map((indices) => ({ indices, send: () => sendBundle(indices) })),
    );
    woken();
  };
  enqueue(new Set(steps.map((_, index) => index).filter((index) => !held.has(index))));
  const claims = claimFiles(transfer, retrying, claiming, enqueue)
    .catch((error: unknown) => {
      if (!(error instanceof RequestError && error.status === 401)) throw error;
      // As for a send: every other request would be refused too.
      state.signedOut = true;
      controller.abort();
    })
    .finally(() => {
      filling = false;
      woken();
    });
  const worker = async () => {
    for (;;) {
      const job = queue.shift();
      if (job === undefined) {
        if (!filling || controller.signal.aborted) return;
        await new Promise<void>((resolve) => wake.push(resolve));
        continue;
      }
      try {
        await job.send();
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof RequestError && error.status === 401) {
          // Every other request would be refused too: stop, and resume from what was sent once signed in again.
          state.signedOut = true;
          controller.abort();
          return;
        }
        for (const index of job.indices) {
          state.files[index]!.state = 'failed';
        }
        state.error ??= uploadFailure(error);
      }
      update();
    }
  };
  await Promise.all([claims, ...Array.from({ length: CONCURRENT_SENDS }, worker)]);
}

async function createRegistration(root: HTMLElement) {
  const packageId = root.dataset['packageId'];
  const addOnTrackId = root.dataset['addOnTrackId'];
  const draft = (await (
    await postJSON('/v0/registrations', {
      publisherId: root.dataset['publisherId'] ?? '',
      declareAfterUpload: true,
      termsVersion: root.dataset['termsVersion'] ?? '',
      ...(packageId === undefined ? {} : { packageId }),
      ...(addOnTrackId === undefined ? {} : { addOnTrackId }),
    })
  ).json()) as { id: string };
  return draft;
}

const visibleTracks = new WeakMap<HTMLElement, Element>();

function renderUploadProgress(
  upload: LiveUpload,
  target: HTMLElement,
  running: boolean,
  content: ReturnType<typeof statusView>,
  count = 0,
) {
  const modal = upload.root.closest('dialog');
  const close = modal?.querySelector<HTMLButtonElement>('form[method="dialog"] button');
  if (close) close.disabled = running;
  const t = messages();
  const heading = count ? t.uploadingTracks(count) : t.uploading;
  const title = modal?.querySelector<HTMLElement>('[data-progress-title]');
  const original = modal?.querySelector<HTMLElement>('[data-static-title]');
  if (title && original) {
    original.hidden = running && count > 0;
    renderOwned(original.hidden ? html`${heading}` : html``, title);
  }
  const view = html`<div class="flex h-full min-w-0 flex-col gap-3">
    ${running ? html`<p class="bg-muted flex items-start gap-2 rounded-md p-3 text-sm font-medium" role="status">${uploadIcon(TriangleAlert)} ${t.bulkRunning}</p>` : nothing}
    ${content}
  </div>`;
  if (running && !modal && !isDocked(upload)) {
    renderOwned(
      html`<dialog class="dialog" aria-label=${heading} @cancel=${(event: Event) => event.preventDefault()}>
        <div class="w-full max-w-2xl overflow-y-auto">
          <header><h2>${heading}</h2></header>
          <section>${view}</section>
        </div>
      </dialog>`,
      target,
    );
    const dialog = target.querySelector('dialog')!;
    if (!dialog.open && dialog.isConnected) dialog.showModal();
  } else renderOwned(view, target);
  const current = target.querySelector('[data-current-track]');
  const list = current?.parentElement;
  if (current && list && visibleTracks.get(target) !== current) {
    visibleTracks.set(target, current);
    list.scrollTop +=
      current.getBoundingClientRect().top -
      list.getBoundingClientRect().top -
      (list.clientHeight - current.clientHeight) / 2;
  }
}

/** Coalesce frequent transfer updates into one render per frame. */
function scheduleProgress(draw: () => void) {
  let scheduled = false;
  return () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      draw();
    });
  };
}

function bindUploadDialog(root: HTMLElement, busy: () => boolean, onClose: () => void) {
  const dialog = root.closest('dialog');
  dialog?.addEventListener('cancel', (event) => {
    if (busy()) event.preventDefault();
  });
  dialog?.addEventListener('close', onClose);
}

/** Closing the dialog of a finished bulk upload makes room for the next, and the page lists what was registered. */
function leaveBatch(upload: LiveUpload, form: HTMLFormElement | null) {
  form?.reset();
  reloadInto(upload);
}

function clearBatchList(list: HTMLElement | null) {
  if (!list) return;
  renderOwned(html``, list);
  list.hidden = true;
}

export function mountUpload(root: HTMLElement): void {
  // A draft page uploads into its draft; the registrations page starts one with the first files chosen.
  let draftId = root.dataset['draftId'] ?? '';
  const startPath = location.pathname;
  const form = root.querySelector<HTMLFormElement>('[data-bulk-form]');
  const list = document.querySelector<HTMLElement>('[data-bulk-progress]');
  let items: BulkItem<DistributionFile>[] = [];
  let active: BulkItem<DistributionFile> | undefined;
  let settings: Map<string, FormData> | undefined;
  let review: ReturnType<typeof reviewTracks> | undefined;
  let resumedProgress = 0;
  let batch: 'running' | 'paused' | 'failed' | 'done' | undefined;
  /** Whether the files sent were committed, after which the Registry carries on without the page. */
  let committed = false;

  /** Starts the registration this upload begins, once; uploading is agreeing to the terms shown beside it. */
  async function ensureDraft(signal: AbortSignal) {
    if (draftId !== '') return;
    const draft = await sendWithinLimit(() => createRegistration(root), signal);
    draftId = draft.id;
    if (active) {
      active.draftId = draftId;
      return;
    }
    // A reload now opens the draft, where the same files resume; a docked upload's draft is not the page in view.
    if (!isDocked(upload)) history.replaceState(history.state, '', `/drafts/${draftId}`);
  }

  const picker = root.querySelector<HTMLElement>('[data-upload-picker]')!;
  const status = root.querySelector<HTMLElement>('[data-upload-status]')!;
  let picked: DistributionFile[] = [];
  let controller: AbortController | undefined;
  const state: UploadState = { files: [], running: false, committing: false, reused: { files: 0, bytes: 0 } };
  let choosing = false;
  const isBusy = () => choosing || state.running || state.committing;
  const registration = watchRegistration(isBusy, () => update());
  const upload = keepUpload({
    root,
    list,
    active: () => isBusy() || batch === 'running',
    pending: () =>
      isBusy() || (items.length > 0 ? batch !== undefined && batch !== 'done' : state.files.length > 0 && !committed),
    home: () => ({ draftId: items.length > 0 ? '' : draftId, path: startPath }),
  });

  const update = scheduleProgress(() => renderNow());
  const busy = () => isBusy() || batch === 'running';
  bindUploadDialog(root, busy, () => {
    if (batch === 'done') leaveBatch(upload, form);
  });
  const renderNow = () => {
    const modal = root.closest('dialog');
    const running = busy();
    picker.hidden = running || items.length > 0;
    const target = batch !== undefined && !modal && list ? list : status;
    target.hidden = false;
    const resume = () => void sendBatch();
    const more = () => form?.reset();
    const content =
      batch !== undefined
        ? batchView(items, active, batch === 'failed', state, { start: resume, commit: resume }, resumedProgress, more)
        : statusView(state, { start: () => void start(), commit: () => void commit() });
    renderUploadProgress(upload, target, running, content, batch ? items.length : 0);
  };

  async function start() {
    if (isBusy() || picked.length === 0) return;
    controller = new AbortController();
    state.running = true;
    state.error = undefined;
    state.signedOut = false;
    renderNow();
    try {
      const paths = prepareUploadPaths(picked);
      if (paths.kind === 'invalid') throw new Error(messages().invalidPath(paths.path, paths.problem));
      if (paths.kind === 'collision') throw new Error(messages().pathCollision(paths.path, paths.previous));
      const current = controller;
      await protectUpload(async () => {
        await ensureDraft(current.signal);
        await transferFiles({ draftId, picked: paths.entries, controller: current, state, update });
      });
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) state.signedOut = true;
      else if (!controller.signal.aborted) state.error = uploadFailure(error);
    } finally {
      state.running = false;
      for (const file of state.files) {
        if (file.state === 'sending' || file.state === 'packing' || file.state === 'checking') file.state = 'waiting';
      }
      update();
    }
    if (!active && state.files.length > 0 && state.files.every((file) => file.state === 'done')) void commit();
  }

  /**
   * Commits the uploaded files, which starts the scan: from here the Registry carries on without the page, to the
   * preparation and the visibility once the registration is sent. The page then opens the draft, unless the author is
   * still typing the registration, which a reload would lose.
   */
  async function commit() {
    state.committing = true;
    state.error = undefined;
    state.notice = messages().startingScan;
    renderNow();
    state.signedOut = false;
    const error = await protectUpload(() => commitFiles(draftId, state));
    if (error !== undefined) {
      state.committing = false;
      state.notice = undefined;
      state.error = error;
      renderNow();
      return;
    }
    committed = true;
    // The draft page opens the registration while it waits.
    if (registration.typing() || !reloadInto(upload, `/drafts/${draftId}`)) {
      state.committing = false;
      state.notice = isDocked(upload) ? messages().scanStartedElsewhere : messages().scanStarted;
      renderNow();
    }
  }

  function selectFiles(files: DistributionFile[]) {
    picked = files;
    committed = false;
    state.files = files.map((entry) => ({ path: entry.path, size: entry.file.size, sent: 0, state: 'waiting' }));
    state.reused = { files: 0, bytes: 0 };
    state.notice = undefined;
  }

  async function sendBatch() {
    if (batch === 'running' || !settings) return;
    const byFolder = settings;
    batch = 'running';
    batch = await runBatch(items, async (item) => {
      active = item;
      draftId = item.draftId ?? '';
      selectFiles(item.files);
      await start();
      if (state.signedOut || controller?.signal.aborted) return 'paused';
      if (state.error !== undefined) return state.error;
      if (!state.files.every((file) => file.state === 'done')) return 'paused';
      state.committing = true;
      state.notice = messages().startingScan;
      update();
      try {
        await protectUpload(() => registerFolder(draftId, byFolder.get(item.folder)!));
        return 'submitted';
      } catch (error) {
        if (error instanceof RequestError && error.status === 401) {
          state.signedOut = true;
          return 'paused';
        }
        return uploadFailure(error);
      } finally {
        state.committing = false;
        state.notice = undefined;
      }
    });
    if (batch !== 'paused') active = undefined;
    resumedProgress = active ? batchProgress(items, state, resumedProgress).overall : 0;
    renderNow();
  }

  if (form)
    bindBulkForm(form, {
      change: () => review?.changed(),
      reset: () => {
        if (batch === 'done') {
          batch = undefined;
          draftId = '';
          settings = undefined;
          controller = undefined;
          selectFiles([]);
          clearBatchList(list);
        }
        review = undefined;
        items = [];
        renderNow();
      },
      submit: () => {
        if (!items.length || batch !== undefined || !review?.ready()) return false;
        settings = review.snapshot();
        void sendBatch();
        return true;
      },
    });

  async function choose(read: () => DistributionFile[] | Promise<DistributionFile[]>) {
    if (isBusy() || items.length > 0) return;
    choosing = true;
    // The page's resume hint gives way to the upload's own progress and controls.
    for (const element of root.closest('section')?.querySelectorAll('[data-upload-next]') ?? []) element.remove();
    try {
      state.notice = messages().readingFiles;
      state.error = undefined;
      renderNow();
      const files = await protectUpload(async () => distributionFiles(await read()));
      if (form && draftId === '') {
        const groups = chartFolders(files);
        if (groups.length > 1) {
          items = groups;
          review = reviewTracks(form, groups);
          form.hidden = false;
          return;
        }
      }
      selectFiles(files);
    } catch (error) {
      state.error = uploadFailure(error);
      return;
    } finally {
      choosing = false;
      state.notice = undefined;
      update();
    }
    await start();
  }

  bindPicker(root, choose);
}

/**
 * Opens the page at `path` (or reloads it) to show what the upload started, and says whether it did. An upload away
 * from its page, or beside another upload that a reload would stop, shows where to go on instead. The history entry
 * keeps its state, by which htmx restores pages.
 */
function reloadInto(upload: LiveUpload, path?: string): boolean {
  if (isDocked(upload) || uploadsPending(upload)) return false;
  if (path !== undefined) history.replaceState(history.state, '', path);
  location.reload();
  return true;
}

export function syncPublicSettings(form: HTMLFormElement) {
  const settings = form.querySelector<HTMLFieldSetElement>('[data-public-settings]');
  if (settings) settings.disabled = !form.querySelector('input[name="releaseVisibility"][value="public"]:checked');
}

/** Keep the server-rendered controls as a single editor. Only changed tracks override shared defaults. */
function reviewTracks(form: HTMLFormElement, items: { folder: string }[]) {
  const t = messages();
  const panel = form.querySelector<HTMLElement>('[data-bulk-folders]')!;
  const actions = form.querySelector<HTMLElement>('[data-bulk-actions]')!;
  const rights = form.querySelector<HTMLElement>('[data-rights-panel]')!;
  const visibility = form.querySelector<HTMLElement>('[data-visibility-panel]')!;
  const terms = form.querySelector<HTMLElement>('[data-bulk-terms]')!;
  let step = 0;
  const prefix = items[0]!.folder.split('/');
  prefix.pop();
  while (prefix.length && !items.every(({ folder }) => folder.startsWith(prefix.join('/') + '/'))) prefix.pop();
  const names = items.map(({ folder }) => (prefix.length ? folder.slice(prefix.join('/').length + 1) : folder));
  const edits = new Map<number, FormData>();
  const permissions = form.querySelector<HTMLFieldSetElement>('[data-public-settings]');
  // Remember inactive values for each track. Only the final submission drops them.
  function readSettings() {
    if (permissions) permissions.disabled = false;
    const values = new FormData(form);
    syncPublicSettings(form);
    return values;
  }
  let common = readSettings();
  let selected = -1;
  let previous = 0;

  function restore(values: FormData) {
    if (permissions) permissions.disabled = false;
    for (const field of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      'input[name]:not([type=hidden]):enabled, select[name]',
    )) {
      if (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio')) {
        field.checked = values.getAll(field.name).includes(field.value);
      } else {
        const value = values.get(field.name);
        if (typeof value === 'string') field.value = value;
      }
    }
    syncPublicSettings(form);
  }
  function save() {
    const current = readSettings();
    if (selected < 0) common = current;
    else if (JSON.stringify([...current]) === JSON.stringify([...common])) edits.delete(selected);
    else edits.set(selected, current);
  }
  function select(index: number) {
    if (index === selected || !form.reportValidity()) return;
    save();
    if (selected >= 0) previous = selected;
    selected = index;
    restore(edits.get(index) ?? common);
    draw();
  }
  function resetTrack() {
    edits.delete(selected);
    restore(common);
    draw();
  }
  function move(next: number) {
    step = next;
    draw();
    panel.querySelector<HTMLElement>('[aria-current="step"]')?.focus();
  }
  function draw() {
    const individual = selected >= 0;
    rights.hidden = step !== 1;
    visibility.hidden = terms.hidden = step !== 2;
    renderOwned(
      html`<div class="flex items-center justify-between gap-2">
        ${step === 0 ? html`<button type="reset" class="btn" data-variant="outline">${t.chooseAgain}</button>` : html`<button type="button" class="btn" data-variant="outline" @click=${() => move(step - 1)}>${t.back}</button>`}
        ${step === 2 ? html`<button class="btn" type="submit" data-bulk-start>${uploadIcon(Upload)} ${t.bulkStart(items.length)}</button>` : html`<button type="button" class="btn" @click=${() => move(step + 1)}>${t.next}</button>`}
      </div>`,
      actions,
    );
    renderOwned(
      html`<div class="grid min-w-0 gap-3 text-sm">
        <div class="grid grid-cols-3 gap-1">
          ${t.steps.map((label, index) => html`<button type="button" aria-current=${index === step ? 'step' : nothing} class="border-b-2 border-transparent pb-2 text-muted-foreground aria-[current=step]:border-primary aria-[current=step]:font-medium aria-[current=step]:text-foreground" @click=${() => move(index)}>${index + 1}. ${label}</button>`)}
        </div>
        ${
          step === 0
            ? html`<div class="grid gap-1">
                  <h3 class="text-base font-semibold">${t.tracksFound(items.length)}</h3>
                  <p class="text-muted-foreground">${t.bulkLead}</p>
                </div>
                <div class="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
                  ${[t.commonSettings, t.individualSettings].map(
                    (label, index) =>
                      html` <button
                        type="button"
                        class="rounded-md px-1 py-2 font-medium aria-pressed:bg-background aria-pressed:shadow-sm"
                        aria-pressed=${String(individual === (index === 1))}
                        @click=${() => select(index ? (individual ? selected : previous) : -1)}
                      >
                        ${label}
                      </button>`,
                  )}
                </div>
                <ol class="max-h-48 overflow-y-auto rounded-md border p-1">
                  ${names.map(
                    (name, index) =>
                      html`<li>
                        <button
                          class="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-left enabled:hover:bg-muted aria-pressed:bg-muted"
                          type="button"
                          ?disabled=${!individual}
                          aria-pressed=${individual ? String(selected === index) : nothing}
                          @click=${() => select(index)}
                        >
                          ${uploadIcon(Folder)}<span class="min-w-0 flex-1 break-all">${name}</span>
                          ${individual && edits.has(index) ? html`<span class="text-xs text-muted-foreground">${t.customized}</span>` : nothing}
                          ${selected === index ? uploadIcon(Check) : nothing}
                        </button>
                      </li>`,
                  )}
                </ol>
                <p class="text-muted-foreground">${individual ? t.individualHint : t.commonHint(items.length)}</p>`
            : individual
              ? html`<div class="flex flex-wrap items-center justify-between gap-2">
                  <select
                    class="select min-w-0 flex-1"
                    aria-label=${t.track}
                    @change=${(event: Event) => select(Number((event.currentTarget as HTMLSelectElement).value))}
                  >
                    ${names.map((name, index) => html`<option value=${index} .selected=${selected === index}>${name}${edits.has(index) ? ' · ' + t.customized : ''}</option>`)}
                  </select>
                  <button type="button" class="text-xs underline" @click=${resetTrack}>${t.useCommon}</button>
                </div>`
              : html`<p class="text-xs text-muted-foreground">${t.commonHint(items.length)}</p>`
        }
      </div>`,
      panel,
    );
  }
  draw();
  return {
    ready: () => step === 2,
    changed() {
      syncPublicSettings(form);
      if (selected < 0) return;
      save();
      draw();
    },
    snapshot() {
      save();
      return new Map(
        items.map(({ folder }, index) => {
          const values = selected < 0 ? common : (edits.get(index) ?? common);
          if (values.get('releaseVisibility') !== 'public') {
            values.delete('publicPackageAllowed');
            values.delete('addOnPolicy');
          }
          return [folder, values];
        }),
      );
    },
  };
}

function bindBulkForm(
  form: HTMLFormElement,
  actions: { change: () => void; reset: () => void; submit: () => boolean },
) {
  form.addEventListener('change', actions.change);
  form.addEventListener('reset', () => {
    form.hidden = true;
    actions.reset();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!actions.submit()) return;
    form.hidden = true;
  });
}

function bindPicker(
  root: HTMLElement,
  choose: (read: () => DistributionFile[] | Promise<DistributionFile[]>) => Promise<void>,
) {
  const fromInput = (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length === 0) return;
    return choose(() => files.map((file) => pickedFile(distributionPathOf(file.name, file.webkitRelativePath), file)));
  };

  for (const input of root.querySelectorAll<HTMLInputElement>('input[type=file]')) {
    input.addEventListener('change', () => void fromInput(input));
  }
  // Folder selection where the browser has it (section 3.2); elsewhere its button is hidden.
  if (!('webkitdirectory' in document.createElement('input'))) {
    root.querySelector('input[data-folder]')?.closest('label')?.setAttribute('hidden', '');
  }
  const zone = root.querySelector<HTMLElement>('[data-drop-zone]');
  zone?.addEventListener('dragover', (event) => {
    event.preventDefault();
    zone.toggleAttribute('data-dragging', true);
  });
  zone?.addEventListener('dragleave', (event) => {
    if (!(event.relatedTarget instanceof Node && zone.contains(event.relatedTarget)))
      zone.removeAttribute('data-dragging');
  });
  zone?.addEventListener('drop', (event) => {
    zone.removeAttribute('data-dragging');
    event.preventDefault();
    const items = [...(event.dataTransfer?.items ?? [])];
    const entries = items.map((item) => item.webkitGetAsEntry?.()).filter((entry) => entry != null);
    const files = [...(event.dataTransfer?.files ?? [])];
    void choose(async () => {
      if (entries.length === 0) return files.map((file) => pickedFile(file.name, file));
      const out: DistributionFile[] = [];
      for (const entry of entries) await walkEntry(entry, '', out);
      return out;
    });
  });
}

interface StatusActions {
  start: () => void;
  commit: () => void;
}

// Rechecking a track starts its file counters at zero. Keep the last overall value until it catches up.
function batchProgress(items: BulkItem<DistributionFile>[], state: UploadState, resumedProgress: number) {
  const done = items.filter((item) => item.submitted).length;
  const bar = uploadProgress(state.files);
  return { done, bar, overall: Math.max(resumedProgress, done + (bar.max ? Math.min(0.99, bar.value / bar.max) : 0)) };
}

function failureReason(error: string, detail?: string) {
  return html`<div class="grid gap-1 text-sm break-words [overflow-wrap:anywhere]">
    <p role="alert">${error}</p>
    ${
      detail
        ? html`<details class="text-muted-foreground">
            <summary class="cursor-pointer">${messages().technical}</summary>
            <code class="block max-h-24 overflow-auto whitespace-pre-wrap">${detail}</code>
          </details>`
        : nothing
    }
  </div>`;
}

function batchView(
  items: BulkItem<DistributionFile>[],
  active: BulkItem<DistributionFile> | undefined,
  failed: boolean,
  state: UploadState,
  actions: StatusActions,
  resumedProgress: number,
  uploadMore: () => void,
) {
  const t = messages();
  const { done, bar, overall: progress } = batchProgress(items, state, resumedProgress);
  const overall = active && !active.submitted ? progress : done;
  const percent = Math.floor((overall / items.length) * 100);
  const failures = items.length - done;
  const trackPercent = bar.max ? Math.floor((100 * bar.value) / bar.max) : 0;
  return html`<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
    <div class="flex justify-between text-sm font-medium"><span>${t.overall}</span><span>${percent}%</span></div>
    ${progressTemplate({ value: overall, max: items.length, label: t.overall, className: 'h-3! shrink-0' })}
    ${
      failures === 0
        ? html`<div class="flex items-start gap-2" role="status">
            <span class="inline-flex text-emerald-600 dark:text-emerald-400">${uploadIcon(Check)}</span>
            <div class="grid gap-1">
              <strong>${t.accepted(done)}</strong>
              <p class="text-muted-foreground text-sm">${t.processing}</p>
            </div>
          </div>`
        : html`<p class="text-muted-foreground text-sm" role="status">${t.bulkProgress(done, items.length)}</p>`
    }
    <ol
      data-batch-list
      class="min-h-0 flex-auto divide-y overflow-y-auto text-sm [dialog:not([data-wide])_&]:max-h-[42vh]"
    >
      ${items.map((item) => {
        const current = item === active;
        const busy = current && (state.running || state.committing);
        const icon = item.submitted
          ? Check
          : item.error
            ? TriangleAlert
            : busy
              ? LoaderCircle
              : current
                ? TriangleAlert
                : Clock;
        return html`<li ?data-current-track=${current} class="grid min-w-0 gap-2 py-3">
          <div class="flex flex-wrap items-center gap-2">
            <span
              class=${item.error ? 'inline-flex text-destructive' : busy ? 'inline-flex animate-spin' : 'inline-flex'}
              >${uploadIcon(icon)}</span
            >
            <span class="min-w-0 flex-1 break-all"
              >${item.draftId ? html`<a class="underline" href=${`/drafts/${item.draftId}`} target="_blank" rel="noopener">${item.folder}</a>` : item.folder}</span
            >
            ${item.submitted ? t.submitted : item.error ? nothing : !current ? t.queued : state.committing ? t.registering : state.running ? `${t.uploading} ${trackPercent}%` : t.paused}
          </div>
          ${item.error ? html`<div class="pl-6">${failureReason(item.error, item.detail)}</div>` : nothing}
          ${current ? statusView(state, actions, item.folder) : nothing}
        </li>`;
      })}
    </ol>
    ${
      failures === 0
        ? html`<footer class="flex flex-col justify-end gap-2 border-t pt-3 sm:flex-row">
            <button type="button" class="btn" data-variant="outline" @click=${uploadMore}>
              ${uploadIcon(Upload)} ${t.uploadMore}
            </button>
            <a class="btn" href="/studio/tracks">${t.manageTracks}</a>
          </footer>`
        : nothing
    }
    ${active && !state.running && !state.committing ? resumePanel(state, actions.start) : nothing}
    ${
      failed
        ? html`<footer class="grid gap-2 border-t pt-3 text-sm">
            <strong role="status">${t.failedCount(failures, items.length)}</strong>
            ${done ? html`<p class="text-muted-foreground">${t.retryHint}</p>` : nothing}
            <button class="btn justify-self-end" type="button" @click=${actions.start}>
              ${uploadIcon(RotateCw)} ${t.retryUploads(failures, items.length)}
            </button>
          </footer>`
        : nothing
    }
  </div>`;
}

function resumePanel(state: UploadState, resume: () => void) {
  const t = messages();
  return html`<div class="grid gap-3 border-t pt-3">
    <div class="flex items-start gap-2 text-sm" role="alert">
      ${uploadIcon(TriangleAlert)}
      <div class="grid gap-1">
        <strong>${state.signedOut ? t.expired : t.interrupted}</strong>
        <p class="text-muted-foreground">${state.signedOut ? t.signedOut : t.resumeHint}</p>
      </div>
    </div>
    <div class="flex flex-wrap justify-end gap-2">
      ${state.signedOut ? html`<a class="btn" data-variant="outline" href=${SIGN_IN_AGAIN_PATH} target="_blank" rel="noopener">${t.uploadLogin} ${uploadIcon(ExternalLink)}</a>` : nothing}
      <button class="btn" type="button" @click=${resume}>${uploadIcon(Play)} ${t.resume}</button>
    </div>
  </div>`;
}

/** The upload's progress and controls, rendered by Lit into the section's empty status root. */
function statusView(state: UploadState, actions: StatusActions, folder?: string) {
  const t = messages();
  const total = state.files.reduce((sum, file) => sum + file.size, 0);
  const sent = Math.round(state.files.reduce((sum, file) => sum + file.sent, 0));
  const bar = uploadProgress(state.files);
  const summary = t.progress(
    state.files.filter((file) => file.state === 'done').length,
    state.files.length,
    sent,
    total,
  );
  const failed = state.files.filter((file) => file.state === 'failed').length;
  const done = state.files.length > 0 && state.files.every((file) => file.state === 'done');
  const activePath = state.running
    ? (
        state.files.find((file) => file.state === 'sending') ??
        state.files.find((file) => file.state === 'packing' && file.packed !== file.size) ??
        state.files.find((file) => file.state === 'checking')
      )?.path
    : undefined;
  return html`
    ${
      folder || state.signedOut || state.error === undefined
        ? nothing
        : html`<div class="flex gap-2 text-sm">
            <span class="text-destructive">${uploadIcon(TriangleAlert)}</span>
            <div class="min-w-0">
              <strong>${t.failedUpload}</strong>${failureReason(state.error.error, state.error.detail)}
            </div>
          </div>`
    }
    ${state.notice === undefined || state.committing ? nothing : waitingStatus(state.notice, true)}
    ${
      state.files.length === 0 || (folder && !state.running)
        ? nothing
        : html`<div class="grid gap-2">
            ${progressTemplate({ value: bar.value, max: bar.max, label: folder ?? summary, className: folder ? 'h-1.5!' : 'h-3!' })}
            ${
              folder
                ? html`<span class="text-muted-foreground text-sm">${t.transfer(sent, total)}</span>`
                : state.committing || state.running
                  ? waitingStatus(state.committing ? (state.notice ?? summary) : summary, true)
                  : html`<p class="text-muted-foreground text-sm" role="status">${summary}</p>`
            }
            ${
              state.running || state.committing
                ? html`<p
                    class="text-muted-foreground min-h-5 truncate text-sm"
                    title=${activePath ?? nothing}
                    data-upload-current-file
                  >
                    <code>${activePath?.split('/').at(-1) ?? nothing}</code>
                  </p>`
                : nothing
            }
            ${
              state.reused.files === 0
                ? nothing
                : html`<p class="text-muted-foreground text-sm" data-upload-reused>
                    ${t.reused(state.reused.files, state.reused.bytes)}
                  </p>`
            }
            ${
              folder || state.running
                ? nothing
                : state.signedOut || (!done && !failed && !state.error)
                  ? resumePanel(state, done ? actions.commit : actions.start)
                  : html`<div class="flex flex-wrap gap-2">
                      ${
                        done && !state.error
                          ? html`<button
                              class="btn"
                              data-size="sm"
                              type="button"
                              ?disabled=${state.committing}
                              @click=${actions.commit}
                            >
                              ${uploadIcon(Check)} ${t.commit}
                            </button>`
                          : html`<button
                              class="btn"
                              data-size="sm"
                              type="button"
                              @click=${done ? actions.commit : actions.start}
                            >
                              ${uploadIcon(RotateCw)} ${t.retry}
                            </button>`
                      }
                    </div>`
            }
          </div>`
    }
  `;
}
