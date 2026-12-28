import { loadLR2SkinFromSourceFiles, type LR2Skin, type LR2SkinConfig } from '@be-music/skin-lr2';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  configureLR2Skins,
  lr2SkinConfigKey,
  parseStoredLR2SkinConfigs,
  serializeStoredLR2SkinConfigs,
  setStoredLR2SkinConfig,
  type StoredLR2SkinConfigs,
} from './lr2-skin-config.ts';

describe('lr2SkinConfigKey', () => {
  it('starts at LR2’s own folder, wherever the theme was dropped from', () => {
    const key = 'lr2files/theme/alpha/play/play_7.lr2skin';
    expect(lr2SkinConfigKey('LR2files/Theme/Alpha/Play/play_7.lr2skin')).toBe(key);
    expect(lr2SkinConfigKey('LR2beta3/LR2files/Theme/Alpha/Play/play_7.lr2skin')).toBe(key);
  });

  it('is the whole path of a theme dropped alone', () => {
    expect(lr2SkinConfigKey('Alpha/Select/select.lr2skin')).toBe('alpha/select/select.lr2skin');
  });
});

describe('the stored picks', () => {
  const config: LR2SkinConfig = {
    options: { SIDE: 901 },
    files: { BOMB: 'RANDOM' },
    offsets: { '40': { x: 4, a: -20 } },
  };

  it('round-trip per skin file under a versioned map', () => {
    const configs: StoredLR2SkinConfigs = new Map([['a.lr2skin', config]]);
    const raw = serializeStoredLR2SkinConfigs(configs);
    expect(JSON.parse(raw)).toEqual({ version: 0, skins: { 'a.lr2skin': config } });
    expect(parseStoredLR2SkinConfigs(raw)).toEqual(configs);
  });

  it('drop what is no pick', () => {
    const raw = JSON.stringify({
      version: 0,
      skins: {
        a: { options: { SIDE: '901', LANE: 910 }, files: { BOMB: 3, NOTE: '' }, offsets: { '40': { x: 'a', q: 1 } } },
        b: { options: [] },
        c: 'text',
      },
    });
    expect(parseStoredLR2SkinConfigs(raw)).toEqual(new Map([['a', { options: { LANE: 910 } }]]));
  });

  it('are none for missing, malformed or other-version data', () => {
    for (const raw of [null, '', '{', '"text"', JSON.stringify({ version: 1, skins: { a: config } })]) {
      expect(parseStoredLR2SkinConfigs(raw).size).toBe(0);
    }
  });

  it('lose a skin’s entry when its picks say nothing', () => {
    const configs: StoredLR2SkinConfigs = new Map();
    setStoredLR2SkinConfig(configs, 'X/LR2files/Theme/A/a.lr2skin', config);
    expect([...configs]).toEqual([['lr2files/theme/a/a.lr2skin', config]]);
    setStoredLR2SkinConfig(configs, 'LR2files/Theme/A/a.lr2skin', { options: {}, offsets: { '40': { x: 0 } } });
    expect(configs.size).toBe(0);
  });
});

describe('configureLR2Skins', () => {
  const image = '#SRC_IMAGE,0,0,0,0,10,10,1,1,0,0\n#DST_IMAGE,0,0,0,0,10,10,0,255,255,255,255,0,0,0,0,0,0,0,0';

  function load(path: string, rows: string, resources?: LR2Skin['resources']): LR2Skin {
    const files = new Map(
      Object.entries({ [path]: rows, 'theme/bg/a.png': '', 'theme/bg/b.png': '' }).map(
        ([file, text]) => [file, new TextEncoder().encode(text)] as const,
      ),
    );
    return loadLR2SkinFromSourceFiles(files, resources !== undefined ? { resources } : {})!;
  }

  function theme(fallback = 'a') {
    const selectSkin = load(
      'theme/select.lr2skin',
      `#CUSTOMFILE,BG,LR2files\\Theme\\theme\\bg\\*.png,${fallback}\n#IMAGE,LR2files\\Theme\\theme\\bg\\*.png\n${image}`,
    );
    return {
      selectSkin,
      decideSkin: load('theme/decide.lr2skin', `#IMAGE,CONTINUE\n${image}`, selectSkin.resources),
      playSkins: { '7': load('theme/play.lr2skin', `#IMAGE,own.png\n${image}`, { images: ['x.png'], fonts: [] }) },
    };
  }
  const imageOf = (skin: LR2Skin | undefined) => skin?.images[0]?.source.imagePath;

  it('leaves the skins as loaded when nothing is picked', () => {
    const { selectSkin, decideSkin } = theme();
    const configured = configureLR2Skins({ playSkins: {}, selectSkin, decideSkin }, new Map(), Math.random);
    expect(configured.selectSkin).toBe(selectSkin);
    expect(configured.decideSkin).toBe(decideSkin);
  });

  it('reads the picked skin again, and the screens that continue its images', () => {
    const configs = new Map([['theme/select.lr2skin', { files: { BG: 'b' } }]]);
    const configured = configureLR2Skins(theme(), configs, Math.random);
    expect(imageOf(configured.selectSkin)).toBe('theme/bg/b.png');
    expect(imageOf(configured.decideSkin)).toBe('theme/bg/b.png');
    expect(imageOf(configured.playSkins['7'])).toBe('own.png');
  });

  it('draws a RANDOM file of the changed skin alone', () => {
    const skins = theme('RANDOM');
    const random = vi.fn(() => 0.9);
    const kept = configureLR2Skins(skins, new Map(), random, () => false);
    expect(kept.selectSkin).toBe(skins.selectSkin);
    expect(random).not.toHaveBeenCalled();
    expect(imageOf(configureLR2Skins(skins, new Map(), random).selectSkin)).toBe('theme/bg/b.png');
  });
});
