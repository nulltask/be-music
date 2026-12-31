import { html, type TemplateResult } from 'lit';
import { afterEach, expect, test } from 'vite-plus/test';
import { BeMusicElement } from '../base.ts';
import { setBeMusicTheme } from '../theme.ts';
import { basecoatTheme } from '../themes/basecoat.ts';
import { gameplayStyles } from './gameplay.ts';
import { screenStyles } from './screen.ts';

/** The folds of the select and gameplay screens, with the classes that style them there. */
class FoldsElement extends BeMusicElement {
  static override styles = [screenStyles, gameplayStyles];
  protected override render(): TemplateResult {
    return html`<details class="folder-filters"><summary>Filter this folder</summary></details>
      <details class="hud-details"><summary>All play information</summary></details>
      <div class="portrait-actions">
        <details class="play-menu"><summary class="btn">Menu</summary></details>
      </div>`;
  }
}
customElements.define('test-folds', FoldsElement);

afterEach(() => {
  setBeMusicTheme(customElements, []);
  document.body.replaceChildren();
});

test.each([
  ['without a theme', []],
  ['with the Basecoat theme, which hides the triangle of the browser', basecoatTheme],
] as const)('draws one triangle before every fold %s, turned down while it is open', async (_name, theme) => {
  setBeMusicTheme(customElements, theme);
  const folds = new FoldsElement();
  document.body.append(folds);
  await folds.updateComplete;
  const summaries = [...folds.shadowRoot!.querySelectorAll('summary')];
  expect(summaries).toHaveLength(3);
  for (const summary of summaries) {
    const triangle = getComputedStyle(summary, '::before');
    expect(triangle.clipPath).toContain('polygon');
    expect(Number.parseFloat(triangle.width)).toBeGreaterThan(4);
    expect(triangle.rotate).toBe('none');
    expect(getComputedStyle(summary).listStyleType).toBe('none');
    (summary.parentElement as HTMLDetailsElement).open = true;
    expect(getComputedStyle(summary, '::before').rotate).toBe('90deg');
  }
});
