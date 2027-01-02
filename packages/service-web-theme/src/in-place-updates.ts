/**
 * What a service's pages do around htmx's in-place updates: the requests that take a part of a page (`hx-select`) from
 * the page the server answers with. The module reads htmx's events and does not import htmx, which each service bundles.
 *
 * The state of an update lives in the handlers `start` returns for it, so two updates under way at once (a poll and a
 * form) cannot take each other's.
 */

/** A request htmx is about to send. */
export interface InPlaceRequest {
  /** The element that sends it: a form, a link, a poll. */
  source: Element | null;
  method: string;
  action: string;
  /** Whether it brings the whole page, as Back and Forward do, rather than a part. */
  wholePage: boolean;
}

/** Why an update did not arrive. */
export interface InPlaceFailure {
  /** The status of an answer the page cannot take a part from; `undefined` when no answer came. */
  status: number | undefined;
  error: unknown;
}

/** What the page does for one update. */
export interface InPlaceUpdate {
  /** The new part is in the page. */
  updated?(): void;
  /** Nothing in the page changed: the network failed, the server failed, or its answer is no page of the service. */
  failed?(failure: InPlaceFailure): void;
  /** The update is over, however it ended. */
  finished?(): void;
}

/** The part of htmx's request context read here. htmx keeps one object per request and hands it to each event. */
interface RequestContext {
  sourceElement?: unknown;
  target?: unknown;
  select?: unknown;
  request?: { method?: string; action?: string; signal?: AbortSignal };
  response?: { status?: number };
}

interface SwapTask {
  type?: string;
  fragment?: ParentNode;
}

interface UpdateDetail {
  ctx?: RequestContext;
  tasks?: SwapTask[];
  error?: unknown;
}

const detailOf = (event: Event) => (event as CustomEvent<UpdateDetail>).detail ?? {};

/**
 * Whether the page can take its part from an answer. A server that fails, or a proxy that answers in its place, sends a
 * page without the part; htmx would put that nothing in the page, and what the visitor sees and typed would be gone.
 */
export function answersPart(
  answer: { select?: unknown; status?: number | undefined },
  tasks: readonly SwapTask[],
): boolean {
  if (answer.select === undefined || answer.select === null || answer.select === '') return true;
  if (answer.status !== undefined && answer.status >= 500) return false;
  return (tasks.find((task) => task.type === 'main')?.fragment?.childElementCount ?? 0) > 0;
}

/**
 * Calls `start` before each request htmx sends, and the handlers it returns as that update goes on. `start` returns
 * `false` to keep the request from going. A request that a newer one replaced (`hx-sync`) neither updates nor fails.
 */
export function watchInPlaceUpdates(root: Document, start: (request: InPlaceRequest) => InPlaceUpdate | false): void {
  const updates = new WeakMap<RequestContext, InPlaceUpdate>();
  const updateOf = (ctx: RequestContext | undefined) => (ctx === undefined ? undefined : updates.get(ctx));

  root.addEventListener('htmx:before:request', (event) => {
    const { ctx } = detailOf(event);
    if (ctx === undefined) return;
    const update = start({
      source: ctx.sourceElement instanceof Element ? ctx.sourceElement : null,
      method: ctx.request?.method?.toUpperCase() ?? 'GET',
      action: ctx.request?.action ?? '',
      wholePage: ctx.target === root.body,
    });
    if (update === false) event.preventDefault();
    else updates.set(ctx, update);
  });
  root.addEventListener('htmx:before:swap', (event) => {
    const { ctx, tasks } = detailOf(event);
    const update = updateOf(ctx);
    const status = ctx?.response?.status;
    if (update === undefined || answersPart({ select: ctx?.select, status }, tasks ?? [])) return;
    event.preventDefault();
    update.failed?.({ status, error: new Error(`The answer has no part for the page (HTTP ${status}).`) });
  });
  root.addEventListener('htmx:after:swap', (event) => updateOf(detailOf(event).ctx)?.updated?.());
  root.addEventListener('htmx:error', (event) => {
    const { ctx, error } = detailOf(event);
    if (error instanceof DOMException && error.name === 'AbortError' && ctx?.request?.signal?.reason !== 'timeout')
      return;
    updateOf(ctx)?.failed?.({ status: ctx?.response?.status, error });
  });
  root.addEventListener('htmx:finally:request', (event) => {
    const { ctx } = detailOf(event);
    const update = updateOf(ctx);
    if (ctx !== undefined) updates.delete(ctx);
    update?.finished?.();
  });
}

/** A form control that can be turned off: a button, a field or a fieldset. */
export type Control = Element & { disabled: boolean };

const HELD = 'data-held';

/**
 * Turns `controls` off while their action is under way and returns what turns them on again. The server's page decides
 * what is on: a control it keeps off is not touched, and one that an in-place update brought up to date meanwhile stays
 * as the update left it, since the update takes the mark away.
 */
export function holdControls(controls: Iterable<Control>): () => void {
  const held = [...controls].filter((control) => !control.disabled);
  for (const control of held) {
    control.disabled = true;
    control.setAttribute(HELD, '');
  }
  return () => {
    for (const control of held) {
      if (!control.hasAttribute(HELD)) continue;
      control.removeAttribute(HELD);
      control.disabled = false;
    }
  };
}
