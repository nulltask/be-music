import { describe, expect, it } from 'vite-plus/test';
import { createHash } from 'node:crypto';
import { SERVICE_CSS, SERVICE_STYLESHEET_PATH } from './index.ts';

describe('SERVICE_CSS', () => {
  it('compiles Basecoat components and keeps dark colors on the system scheme', () => {
    expect(SERVICE_CSS).toContain('.btn{');
    expect(SERVICE_CSS).toContain('.card{');
    expect(SERVICE_CSS).toContain('@media (prefers-color-scheme:dark){:root{--background:');
    for (const token of [
      '--background:',
      '--foreground:',
      '--card-foreground:',
      '--popover:',
      '--primary-foreground:',
      '--secondary:',
      '--muted-foreground:',
      '--accent:',
      '--destructive:',
      '--border:',
      '--input:',
      '--ring:',
      '--radius:',
      '--chart-1:',
      '--sidebar:',
    ]) {
      expect(SERVICE_CSS).toContain(token);
    }
    expect(SERVICE_CSS).not.toMatch(/--(?:bg|fg|soft|line|danger|primary-fg):/u);
    expect(SERVICE_CSS).toMatch(/header nav :is\(a, ?button\)\.btn:active\{[^}]*translate:none/);
    expect(SERVICE_CSS).toContain('.btn:focus-visible');
  });

  it('draws a triangle before every fold, since Basecoat hides the one of the browser', () => {
    expect(SERVICE_CSS).toContain('summary::-webkit-details-marker{display:none}');
    expect(SERVICE_CSS).toMatch(/details>summary:not\(\.list-none\)::?before\{[^}]*clip-path:polygon/);
    expect(SERVICE_CSS).toMatch(/details\[open\]>summary:not\(\.list-none\)::?before\{rotate:90deg\}/);
  });
});

describe('SERVICE_STYLESHEET_PATH', () => {
  it('names the stylesheet after its content, so a new build gets a new URL', () => {
    const hash = createHash('sha256').update(SERVICE_CSS).digest('hex').slice(0, 12);
    expect(SERVICE_STYLESHEET_PATH).toBe(`/assets/service.${hash}.css`);
  });
});
