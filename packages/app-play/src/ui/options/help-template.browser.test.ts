import { html, render } from 'lit';
import { afterEach, expect, test } from 'vite-plus/test';
import { OptionHelp } from './help.ts';
import { OPTIONS_HELP_TEMPLATE } from './help-template.ts';

afterEach(() => document.body.replaceChildren());

test.each([
  ['Course', 'Difficulty tables', '難易度表'],
  ['Capture', 'Record every play', 'プレイからリザルトまで録画'],
  ['Capture', 'Recorded result duration (s)', '録画を続ける時間'],
])('looks up Japanese help for %s → %s by the original control label', (section, label, expected) => {
  const root = document.createElement('div');
  document.body.append(root);
  render(
    html`<div data-options-folder data-option-title=${section}><div data-option-label=${label}></div></div>
      ${OPTIONS_HELP_TEMPLATE}`,
    root,
  );
  const help = new OptionHelp(root, () => 'ja');
  expect(help.text(root.querySelector<HTMLElement>('[data-option-label]')!)).toContain(expected);
});
