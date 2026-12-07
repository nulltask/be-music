// The Dashboard page's script: the Registry card (docs/registry-spec.md section 3.1). The browser reads the summary
// with the Registry's own session, so the Dashboard Worker needs no binding to the Registry, which already binds to
// Accounts on this Worker. When the Registry does not answer, the page stays as the server rendered it.
import { render } from 'lit';
import { registrySummaryState, registrySummaryTemplate, type RegistrySummaryState } from './registry-summary.ts';

const SUMMARY_TIMEOUT_MS = 5000;

const root = document.querySelector<HTMLElement>('[data-registry-summary]');
if (root !== null) {
  const { registryOrigin, playOrigin, accountId } = root.dataset;
  const locale = document.documentElement.lang === 'ja' ? 'ja' : 'en';
  if (registryOrigin !== undefined && playOrigin !== undefined && accountId !== undefined) {
    const origins = { registry: registryOrigin, play: playOrigin };
    const draw = (state: RegistrySummaryState) => render(registrySummaryTemplate(state, locale, origins), root);
    draw({ kind: 'loading' });
    void (async () => {
      try {
        const response = await fetch(new URL('/v1/me/summary', registryOrigin), {
          credentials: 'include',
          signal: AbortSignal.timeout(SUMMARY_TIMEOUT_MS),
        });
        const body: unknown = response.ok ? await response.json() : null;
        draw(registrySummaryState(response.status, body, accountId));
      } catch {
        draw({ kind: 'unavailable' });
      }
    })();
  }
}
