import { renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import type { AddOnBase } from '../drafts/add-ons.ts';
import { OUTCOME_GROUP, registerLabel, registerNote } from './register-outcome.ts';
import { pageText } from './text.ts';

const t = pageText('en');
const render = (template: ReturnType<typeof registerLabel>) =>
  renderHTML(template as Parameters<typeof renderHTML>[0])
    .replaceAll(/<!--.*?-->/gs, '')
    .replaceAll('&#39;', "'");
const addOn = (policy: string | null, more: object = {}) => ({
  base: policy === null ? null : ({ add_on_policy: policy } as AddOnBase),
  rejected: false,
  allowed: false,
  ...more,
});

describe('the button that registers a track', () => {
  test.each([undefined, addOn('open', { allowed: true })])('names what each visibility leads to', (input) => {
    const label = render(registerLabel(t, input));
    const note = render(registerNote(t, input));
    for (const visibility of ['public', 'unlisted', 'private'] as const) {
      // One text a visibility, in view while the form has it chosen.
      const shown = `${OUTCOME_GROUP.replace('group/', 'group-has-[[name=releaseVisibility][value=' + visibility + ']:checked]/')}:inline`;
      for (const html of [label, note]) {
        expect(html).toContain(`<span class="hidden ${shown}" data-outcome="${visibility}">`);
      }
      expect(label).toContain(`>${t.settings.register[visibility]}</span>`);
      expect(note).toContain(`>${t.settings.afterRegister[visibility]}</span>`);
    }
  });

  test('asks for approval where the main BMS’s creator approves add-ons', () => {
    expect(render(registerLabel(t, addOn('approval')))).toBe('Register and request approval');
    expect(render(registerNote(t, addOn('approval')))).toContain('creator approves the add-on');
  });

  test.each([
    ['was declined', addOn('approval', { rejected: true })],
    ['has a main BMS that takes no add-ons', addOn('closed')],
    ['has a main BMS held for review', addOn('open')],
    ['has no main BMS any more', addOn(null)],
  ])('promises nothing for an add-on that %s', (_name, input) => {
    expect(render(registerLabel(t, input))).toBe('Register track');
    expect(render(registerNote(t, input))).toContain(t.settings.background);
  });
});
