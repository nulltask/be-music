import { collectResultSync } from '@lit-labs/ssr/lib/render-result.js';
import { expect, test, vi } from 'vite-plus/test';
import { html } from 'lit';
import { render } from '@lit-labs/ssr';
import { BeMusicLocalTimeElement, BeMusicStatusElement, defineServiceUI, localTimeTemplate } from './client.ts';

test('registration is explicit, idempotent, and refuses a different implementation', () => {
  const elements = new Map<string, CustomElementConstructor>();
  const define = vi.fn((name: string, constructor: CustomElementConstructor) => elements.set(name, constructor));
  const registry = { get: (name: string) => elements.get(name), define } as unknown as CustomElementRegistry;
  expect(elements.size).toBe(0);
  defineServiceUI(registry);
  defineServiceUI(registry);
  expect(define.mock.calls).toEqual([
    ['be-music-status', BeMusicStatusElement],
    ['be-music-local-time', BeMusicLocalTimeElement],
  ]);
  elements.set('be-music-status', class {} as CustomElementConstructor);
  expect(() => defineServiceUI(registry)).toThrow('Conflicting be-music-status');
  elements.set('be-music-status', BeMusicStatusElement);
  elements.set('be-music-local-time', class {} as CustomElementConstructor);
  expect(() => defineServiceUI(registry)).toThrow('Conflicting be-music-local-time');
});

test('a server notice remains fallback content and client messages are escaped', () => {
  defineServiceUI();
  const fallback = collectResultSync(render(html`<be-music-status>Server notice</be-music-status>`));
  expect(fallback).toContain('<slot>');
  expect(fallback).toContain('Server notice');
  const message = collectResultSync(
    render(html`<be-music-status .message=${'<img src=x>'}>Server notice</be-music-status>`),
  );
  expect(message).toContain('&lt;img src=x&gt;');
  expect(message).not.toContain('<img src=x>');
  expect(message).not.toContain('<svg');
  const failure = collectResultSync(
    render(
      html`<be-music-status
        .message=${'Failed'}
        .state=${'error'}
        .detail=${{ label: 'Details', text: '<b>HTTP 503</b>' }}
      ></be-music-status>`,
    ),
  );
  expect(failure).toContain('<svg');
  expect(failure).toContain('line error');
  expect(failure).toContain('Details');
  expect(failure).toContain('&lt;b&gt;HTTP 503&lt;/b&gt;');
});

test('a local time keeps its UTC text as the server fallback and tooltip', () => {
  const markup = (value: unknown) => collectResultSync(render(value)).replace(/<!--[^>]*-->/g, '');
  const output = markup(
    localTimeTemplate({
      at: Date.UTC(2026, 9, 13, 6, 20),
      fallback: '13 Oct 2026, 06:20 UTC',
      precision: 'datetime',
      locale: 'en-GB',
    }),
  );
  expect(output).toContain('<be-music-local-time');
  expect(output).toContain('datetime="2026-10-13T06:20:00.000Z"');
  expect(output).toContain('precision="datetime"');
  expect(output).toContain('locale="en-GB"');
  expect(output).toContain('title="13 Oct 2026, 06:20 UTC">13 Oct 2026, 06:20 UTC</time>');
  const short = markup(
    localTimeTemplate({ at: '2026-10-13T06:20:00Z', fallback: 'utc', text: '2026-10-13', precision: 'day' }),
  );
  expect(short).toContain('title="utc">2026-10-13</time>');
  expect(short).not.toContain('locale=');
});
