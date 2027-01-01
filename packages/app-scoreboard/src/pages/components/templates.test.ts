import { expect, test } from 'vite-plus/test';
import { renderHTML } from '@be-music/service-web-theme/server';
import { messagesFor } from '../i18n/index.ts';
import { ShareCard } from './share-card.ts';
import { LocalTime, Toggle } from './basics.ts';
import { ResultCards, RivalButton } from './lists.ts';

const compact = (html: string) => html.replace(/\s+>/g, '>');

test('share JSON preserves replacement tokens and cannot terminate its script', () => {
  const title = "$& $` $' </script><img src=x onerror=alert(1)>";
  const data = { title };
  const output = renderHTML(
    ShareCard(
      {
        data,
        text: title,
        pageURL: 'https://scoreboard.be-music.app/scores/x',
        image: '/card',
        hasCard: false,
        upload: '/upload?x="<evil>',
      },
      messagesFor('en'),
    ),
  );
  const scripts = [...output.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)];
  expect(scripts).toHaveLength(1);
  expect(JSON.parse(scripts[0]![1]!)).toEqual(data);
  expect(output).not.toContain('<img src=x');
  expect(output).not.toContain('<evil>');
  expect(output).toContain('data-upload="/upload?x=&quot;&lt;evil&gt;"');
});

test('localized templates have no ambient language state and retain htmx link contracts', () => {
  const props = {
    label: 'Anonymous',
    on: true,
    href: '/?anonymous=1&every=1',
    help: 'filters' as const,
    description: '<unsafe>',
  };
  const english = () => compact(renderHTML(Toggle(props, messagesFor('en'))));
  const before = english();
  const japanese = compact(renderHTML(Toggle(props, messagesFor('ja'))));
  const after = english();
  for (const output of [before, japanese, after]) {
    expect(output).toContain('href="/?anonymous=1&amp;every=1"');
    expect(output).toContain('hx-get="/?anonymous=1&amp;every=1"');
    expect(output).toContain('hx-select="main"');
    expect(output).toContain('hx-select-oob="#site-header:outerMorph"');
    expect(output).toContain('hx-swap="outerMorph"');
    expect(output).toContain('hx-push-url="true"');
    expect(output).toContain('aria-checked="true"');
    expect(output).toContain('&lt;unsafe&gt;');
    expect(output).not.toContain('<!--lit-');
  }
  expect(before).toContain(messagesFor('en').help.more);
  expect(japanese).toContain(messagesFor('ja').help.more);
  expect(after).not.toContain(messagesFor('ja').help.more);
});

test('local times keep native UTC fallback markup before the client upgrades', () => {
  const output = renderHTML(LocalTime({ at: Date.UTC(2026, 9, 13, 6, 20), precision: 'relative' }));
  expect(output).toContain('<be-music-local-time');
  expect(output).toContain('precision="relative"');
  expect(output).toMatch(/<time[\s\S]*datetime="2026-10-13T06:20:00.000Z"/);
  expect(output).toContain('2026-10-13 06:20 UTC');
  expect(output).not.toContain('<!--lit-');
});

test("a ranking row's rival button names itself in a tooltip, as it is only an icon", () => {
  const t = messagesFor('en');
  const html = renderHTML(RivalButton({ handle: 'ann', displayName: 'Ann', rival: false }, t));
  expect(html).toContain(`aria-label="${t.lists.addRival('Ann')}"`);
  expect(html).toContain(`data-tooltip="${t.lists.addRival('Ann')}"`);
  expect(html).not.toContain('title=');
});

test('a ruleset without figures keeps its card and says why, and a truncated result says it is not ranked', () => {
  const result = {
    exScore: 1612,
    noteCount: 1250,
    clearLamp: 1,
    missCount: 21,
    maxCombo: 300,
    gaugeType: 'EX-HARD',
    gaugeFinal: 12,
    judges: {},
  };
  const props = {
    results: [
      { ...result, ruleset: 'dx', outcome: 'truncated' },
      { ...result, ruleset: 'beatoraja', outcome: null },
    ],
    unscored: [{ ruleset: 'lr2' as const, reason: 'gauge' as const }],
    playedRuleset: 'beatoraja',
    displayRuleset: 'lr2',
  };
  const cards = renderHTML(ResultCards(props, messagesFor('en')))
    .split(/<section\s+class="card/)
    .slice(1);
  expect(cards).toHaveLength(3);
  const [lr2, beatoraja, dx] = cards as [string, string, string];
  expect(lr2).toContain('LR2 doesn’t have this gauge, so it can’t score the play.');
  expect(lr2).toContain('data-state="selected"');
  expect(lr2).not.toContain('<dl');
  expect(beatoraja).toContain('1612');
  expect(beatoraja).not.toContain('unranked');
  expect(dx).toContain('scored in part, unranked');
  expect(dx).toContain('it would have continued under DX Mode');
  expect(dx).toContain('1612');
  expect(renderHTML(ResultCards(props, messagesFor('ja')))).toContain('このゲージは LR2 にないため、採点できません。');
});
