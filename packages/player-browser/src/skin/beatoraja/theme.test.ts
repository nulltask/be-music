import { describe, expect, it, vi } from 'vite-plus/test';
import { pickBeatorajaPlaySkin } from '@be-music/skin-beatoraja';
import {
  chartPlayVariantForBeatorajaVariant,
  loadBeatorajaThemeFromFiles,
  pickBeatorajaPlayableSkinVariant,
  pickBeatorajaPlayableVariant,
  summarizeBeatorajaPlaySkins,
} from './theme.ts';

class FakeFile {
  public readonly webkitRelativePath: string;
  private readonly bytes: Uint8Array;
  constructor(webkitRelativePath: string, bytes: Uint8Array) {
    this.webkitRelativePath = webkitRelativePath;
    this.bytes = bytes;
  }
  get name(): string {
    return this.webkitRelativePath.split('/').at(-1) ?? this.webkitRelativePath;
  }
  arrayBuffer(): Promise<ArrayBuffer> {
    const ab = new ArrayBuffer(this.bytes.byteLength);
    new Uint8Array(ab).set(this.bytes);
    return Promise.resolve(ab);
  }
}

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function jsonSkin(type: number, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ type, name: `skin-${type}`, w: 1280, h: 720, ...extra });
}

describe('loadBeatorajaThemeFromFiles', () => {
  it('reads files and discovers per-scene entries', async () => {
    const files = [
      new FakeFile('skin/default/play24.json', enc(jsonSkin(16))),
      new FakeFile('skin/default/select.json', enc(jsonSkin(5))),
      new FakeFile('skin/default/courseresult.json', enc(jsonSkin(15))),
      new FakeFile('skin/default/system.png', enc('not-a-skin')),
    ];
    const bundle = await loadBeatorajaThemeFromFiles(files);
    expect(bundle.theme.playSkins['24']?.entryPath).toBe('skin/default/play24.json');
    expect(bundle.theme.selectSkin?.entryPath).toBe('skin/default/select.json');
    expect(bundle.theme.courseResultSkin?.entryPath).toBe('skin/default/courseresult.json');
    expect(bundle.warnings).toEqual([]);
  });

  it('records warnings for malformed JSON skins without aborting discovery', async () => {
    const files = [
      new FakeFile('skin/default/play.json', enc('not json')),
      new FakeFile('skin/default/select.json', enc(jsonSkin(5))),
    ];
    const bundle = await loadBeatorajaThemeFromFiles(files);
    expect(bundle.theme.selectSkin?.entryPath).toBe('skin/default/select.json');
    expect(bundle.warnings.length).toBeGreaterThan(0);
  });

  it('warns of a file it cannot read, and loads the theme without it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const lost = new FakeFile('skin/default/system.png', enc(''));
    lost.arrayBuffer = () => Promise.reject(new Error('gone'));
    const bundle = await loadBeatorajaThemeFromFiles([
      new FakeFile('skin/default/select.json', enc(jsonSkin(5))),
      lost,
    ]);
    expect(bundle.theme.selectSkin?.entryPath).toBe('skin/default/select.json');
    expect(bundle.files.has('skin/default/system.png')).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]!.join(' ')).toContain('skin/default/system.png');
    warn.mockRestore();
  });

  it('keeps unrelated beatoraja distribution binaries deferred', async () => {
    const files = [
      new FakeFile('skin/default/play7.json', enc(jsonSkin(0))),
      new FakeFile('skin/default/system.png', enc('image bytes')),
      new FakeFile('beatoraja/jre/lib/modules', new Uint8Array(1024)),
      new FakeFile('beatoraja/beatoraja.jar', new Uint8Array(2048)),
    ];
    const bundle = await loadBeatorajaThemeFromFiles(files);

    expect(bundle.theme.playSkins['7']?.entryPath).toBe('skin/default/play7.json');
    expect(bundle.files.get('skin/default/system.png')).toBeInstanceOf(Uint8Array);
    expect(bundle.files.get('beatoraja/jre/lib/modules')).toBe(files[2]);
    expect(bundle.files.get('beatoraja/beatoraja.jar')).toBe(files[3]);
  });

  it('reads the images a skin may ship, libGDX pixmaps (.cim) included, as bytes', async () => {
    const names = ['notes.png', 'notes.tga', 'notes.CIM'].map((name) => `skin/default/${name}`);
    const files = [
      new FakeFile('skin/default/play7.json', enc(jsonSkin(0))),
      ...names.map((name) => new FakeFile(name, enc('image bytes'))),
    ];
    const bundle = await loadBeatorajaThemeFromFiles(files);
    for (const name of names) expect(bundle.files.get(name), name).toBeInstanceOf(Uint8Array);
  });

  it('reads the text files a Lua skin opens, and leaves its videos for when a skin names them', async () => {
    const files = [
      new FakeFile('skin/default/play7.json', enc(jsonSkin(0))),
      new FakeFile('skin/default/parts.txt', enc('a')),
      new FakeFile('skin/default/table.CSV', enc('a,b')),
      new FakeFile('skin/default/bg.mp4', enc('movie')),
    ];
    const bundle = await loadBeatorajaThemeFromFiles(files);
    expect(bundle.files.get('skin/default/parts.txt')).toBeInstanceOf(Uint8Array);
    expect(bundle.files.get('skin/default/table.CSV')).toBeInstanceOf(Uint8Array);
    expect(bundle.files.get('skin/default/bg.mp4')).toBe(files[3]);
  });
});

describe('summarizeBeatorajaPlaySkins', () => {
  it('lists present variants in canonical order', async () => {
    const files = [
      new FakeFile('skin/default/play7.json', enc(jsonSkin(0))),
      new FakeFile('skin/default/play14.json', enc(jsonSkin(2))),
    ];
    const bundle = await loadBeatorajaThemeFromFiles(files);
    expect(summarizeBeatorajaPlaySkins(bundle.theme.playSkins)).toBe('7,14');
  });
});

describe('24-key keyboard play variants', () => {
  it('maps the keyboard chart shapes onto beatorajas play24 / play24d skins', () => {
    expect(pickBeatorajaPlayableVariant({ keys: 24, isDouble: false, isPMS: false })).toBe('24');
    expect(pickBeatorajaPlayableVariant({ keys: 24, isDouble: true, isPMS: false })).toBe('24d');
    // The That-Which-Must-Not-Be-Named shapes are untouched.
    expect(pickBeatorajaPlayableVariant({ keys: 7, isDouble: false, isPMS: false })).toBe('7');
    expect(pickBeatorajaPlayableVariant({ keys: 14, isDouble: true, isPMS: false })).toBe('14');
  });

  it('translates the skin variant spelling into the engines ChartPlayVariant', () => {
    expect(chartPlayVariantForBeatorajaVariant('24')).toBe('24');
    expect(chartPlayVariantForBeatorajaVariant('24d')).toBe('48');
    expect(chartPlayVariantForBeatorajaVariant('7')).toBe('7');
  });

  it('prefers the other keyboard skin before falling back to the That-Which-Must-Not-Be-Named chains', () => {
    expect(pickBeatorajaPlayableSkinVariant({ '24d': {} as never, '7': {} as never }, '24')).toBe('24d');
    expect(pickBeatorajaPlayableSkinVariant({ '7': {} as never }, '24')).toBe('7');
    expect(pickBeatorajaPlayableSkinVariant({}, '24')).toBeUndefined();
    // A theme that only ships play24 can still render a That-Which-Must-Not-Be-Named chart.
    expect(pickBeatorajaPlayableSkinVariant({ '24': {} as never }, '7')).toBe('24');
  });

  it('picks the play skin beatoraja-skin picks, for every chart and theme', () => {
    const variants = ['7', '5', '9', '10', '14', '24', '24d'] as const;
    const entry = (variant: string) => ({ entryPath: `play${variant}.json`, header: { type: 0, w: 1, h: 1 } });
    // Every theme shipping one or two of the variants.
    const themes = variants.flatMap((a, i) => variants.slice(i).map((b) => [...new Set([a, b])]));
    for (const theme of themes) {
      const playSkins = Object.fromEntries(theme.map((variant) => [variant, entry(variant)]));
      for (const desired of variants) {
        const variant = pickBeatorajaPlayableSkinVariant(playSkins, desired);
        expect(variant === undefined ? undefined : playSkins[variant]).toBe(pickBeatorajaPlaySkin(playSkins, desired));
      }
    }
  });
});
