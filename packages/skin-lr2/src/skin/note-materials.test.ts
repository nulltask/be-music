import { describe, expect, it } from 'vite-plus/test';
import { loadLR2SkinFromSourceFiles } from '../skin.ts';
import { listLR2LongNoteSourceKinds } from './note-materials.ts';

const lines = (...rows: string[]): Uint8Array => new TextEncoder().encode(rows.join('\n'));

describe('KaleidBeat note images in an LR2 skin', () => {
  it('reads the CN / HCN / HLN parts, the body images by state and the potion by lane', () => {
    const commands = [
      'CN_START',
      'CN_BODY',
      'CN_END',
      'HCN_START',
      'HCN_BODY',
      'HCN_END',
      'HLN_START',
      'HLN_BODY',
      'HLN_END',
      'LN_BODY_ACTIVE',
      'LN_BODY_INACTIVE',
      'CN_BODY_ACTIVE',
      'CN_BODY_INACTIVE',
      'HCN_BODY_ACTIVE',
      'HCN_BODY_INACTIVE',
      'HCN_REACTIVE',
      'HCN_DAMAGE',
      'HLN_BODY_ACTIVE',
      'HLN_BODY_INACTIVE',
      'HLN_REACTIVE',
      'HLN_DAMAGE',
      'POTION',
    ];
    const skin = loadLR2SkinFromSourceFiles(
      new Map([
        [
          'skin/play.csv',
          lines(
            '#IMAGE,notes.png',
            ...commands.map((command, index) => `#SRC_${command},2,0,${index},0,10,5,1,1,0,0`),
            '#DST_POTION,2,0,0,0,10,5,0,255,255,255,255',
          ),
        ],
      ]),
    );
    const kinds = Object.keys(skin?.notes ?? {}).sort();
    expect(kinds).toEqual(
      [
        'cnstart',
        'cnbody',
        'cnend',
        'hcnstart',
        'hcnbody',
        'hcnend',
        'hlnstart',
        'hlnbody',
        'hlnend',
        'lnbodyactive',
        'lnbodyinactive',
        'cnbodyactive',
        'cnbodyinactive',
        'hcnbodyactive',
        'hcnbodyinactive',
        'hcnreactive',
        'hcndamage',
        'hlnbodyactive',
        'hlnbodyinactive',
        'hlnreactive',
        'hlndamage',
        'potion',
      ].sort(),
    );
    expect(skin?.notes.potion?.[2]).toMatchObject({ imagePath: 'notes.png', x: 21, w: 10, h: 5 });
    expect(skin?.notes.hcndamage?.[2]?.x).toBe(16);
  });
});

describe('listLR2LongNoteSourceKinds', () => {
  it('falls back part by part: CN and HCN to LN, HLN to HCN and then LN', () => {
    expect(listLR2LongNoteSourceKinds('start', 'ln')).toEqual(['lnstart']);
    expect(listLR2LongNoteSourceKinds('start', 'cn')).toEqual(['cnstart', 'lnstart']);
    expect(listLR2LongNoteSourceKinds('end', 'hcn')).toEqual(['hcnend', 'lnend']);
    expect(listLR2LongNoteSourceKinds('end', 'hln')).toEqual(['hlnend', 'hcnend', 'lnend']);
    expect(listLR2LongNoteSourceKinds('body', 'cn')).toEqual(['cnbody', 'lnbody']);
  });

  it('tries the state image, then the plain body, before the next family', () => {
    expect(listLR2LongNoteSourceKinds('body', 'ln', 'active')).toEqual(['lnbodyactive', 'lnbody']);
    expect(listLR2LongNoteSourceKinds('body', 'cn', 'inactive')).toEqual([
      'cnbodyinactive',
      'cnbody',
      'lnbodyinactive',
      'lnbody',
    ]);
    expect(listLR2LongNoteSourceKinds('body', 'hln', 'reactive')).toEqual([
      'hlnreactive',
      'hlnbodyactive',
      'hlnbody',
      'hcnreactive',
      'hcnbodyactive',
      'hcnbody',
      'lnbodyactive',
      'lnbody',
    ]);
    expect(listLR2LongNoteSourceKinds('body', 'hcn', 'damage')).toEqual([
      'hcndamage',
      'hcnbodyinactive',
      'hcnbody',
      'lnbodyinactive',
      'lnbody',
    ]);
    // A state means nothing to the caps.
    expect(listLR2LongNoteSourceKinds('start', 'hcn', 'damage')).toEqual(['hcnstart', 'lnstart']);
  });
});
