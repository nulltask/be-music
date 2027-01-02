import { html } from '@be-music/service-web-theme/server';
import type { ScanChart } from '../scan/analyze.ts';

export function chartIdentifiers(chart: Pick<ScanChart, 'md5' | 'sha256' | 'chartFingerprint'>) {
  return html`
    <div><code class="break-all">MD5 ${chart.md5}</code></div>
    <div><code class="break-all">SHA-256 ${chart.sha256}</code></div>
    <div><code class="break-all">Fingerprint ${chart.chartFingerprint}</code></div>
  `;
}
