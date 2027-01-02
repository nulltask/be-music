// The Dashboard page's script: the Registry and Scoreboard cards (docs/registry-spec.md section 3.1, ADR 0047). The
// browser reads each summary with the service's own session, so the Dashboard Worker needs no binding to either, which
// both already bind to Accounts on this Worker. When a service does not answer, its card stays as the server rendered it.
import { defineServiceUI, watchPageLoads } from '@be-music/service-web-theme/client';
import { render, type TemplateResult } from 'lit';
import { registrySummaryState, registrySummaryTemplate, type RegistrySummaryState } from './registry-summary.ts';
import {
  scoreboardSummaryState,
  scoreboardSummaryTemplate,
  type ScoreboardSummaryState,
} from './scoreboard-summary.ts';

// Shared elements, among them the footer's build time in the viewer's zone.
defineServiceUI();
watchPageLoads();

const SUMMARY_TIMEOUT_MS = 5000;
const locale = document.documentElement.lang === 'ja' ? 'ja' : 'en';

type SummaryState = { kind: 'loading' } | { kind: 'unavailable' };

/** Draws `root` loading, reads `url` with the service's session, then draws what the answer says. */
function fill<State>(
  root: HTMLElement,
  url: URL,
  stateOf: (status: number, body: unknown) => State,
  template: (state: State | SummaryState) => TemplateResult,
): void {
  const draw = (state: State | SummaryState) => render(template(state), root);
  draw({ kind: 'loading' });
  void (async () => {
    try {
      const response = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(SUMMARY_TIMEOUT_MS) });
      const body: unknown = response.ok ? await response.json() : null;
      draw(stateOf(response.status, body));
    } catch {
      draw({ kind: 'unavailable' });
    }
  })();
}

const registry = document.querySelector<HTMLElement>('[data-registry-summary]');
if (registry !== null) {
  const { registryOrigin, playOrigin, accountId } = registry.dataset;
  if (registryOrigin !== undefined && playOrigin !== undefined && accountId !== undefined) {
    const origins = { registry: registryOrigin, play: playOrigin };
    fill<RegistrySummaryState>(
      registry,
      new URL('/v0/me/summary', registryOrigin),
      (status, body) => registrySummaryState(status, body, accountId),
      (state) => registrySummaryTemplate(state, locale, origins),
    );
  }
}

const scoreboard = document.querySelector<HTMLElement>('[data-scoreboard-summary]');
if (scoreboard !== null) {
  const { scoreboardOrigin, playOrigin, accountId } = scoreboard.dataset;
  if (scoreboardOrigin !== undefined && playOrigin !== undefined && accountId !== undefined) {
    fill<ScoreboardSummaryState>(
      scoreboard,
      new URL('/api/v0/me/summary', scoreboardOrigin),
      (status, body) => scoreboardSummaryState(status, body, accountId),
      (state) => scoreboardSummaryTemplate(state, locale, scoreboardOrigin, playOrigin),
    );
  }
}
