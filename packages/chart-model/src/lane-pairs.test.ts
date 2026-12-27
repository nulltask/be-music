import { describe, expect, test } from 'vite-plus/test';
import { pairLaneObjects, type LaneRole, type LaneSpot } from './lane-pairs.ts';

/** `role@place`, with `/order` for the order of its line. */
function lane(...spots: string[]): Array<LaneSpot & { readonly name: string }> {
  return spots.map((name) => {
    const [role, place = ''] = name.split('@');
    const [at, order] = place.split('/');
    return { name, at: Number(at), role: role as LaneRole, ...(order !== undefined && { order: Number(order) }) };
  });
}

function pair(spots: string[], options?: { inTurn?: boolean }) {
  const { pairs, open, strayEnds, endSounds } = pairLaneObjects(lane(...spots), options);
  return {
    pairs: pairs.map(({ start, end }) => `${start.name} ${end.name}`),
    open: open?.name,
    strayEnds: strayEnds.map(({ name }) => name),
    endSounds: [...endSounds].map(([end, sound]) => `${end.name} ${sound.name}`),
  };
}

const NONE = { pairs: [], open: undefined, strayEnds: [], endSounds: [] };

describe('5x / 6x objects', () => {
  test('start and end a note in turn, and the last one stays open', () => {
    expect(pair(['in-turn@1', 'in-turn@2', 'in-turn@3'])).toEqual({
      ...NONE,
      pairs: ['in-turn@1 in-turn@2'],
      open: 'in-turn@3',
    });
  });

  test('two at one place are a start and an end too', () => {
    expect(pair(['in-turn@1', 'in-turn@1', 'in-turn@2', 'in-turn@3']).pairs).toEqual([
      'in-turn@1 in-turn@1',
      'in-turn@2 in-turn@3',
    ]);
  });

  test('keep the ordinary object before them from an end object after them', () => {
    for (const end of ['lnobj@4', 'end@4']) {
      expect(pair(['note@1', 'in-turn@2', 'in-turn@3', end])).toEqual({
        ...NONE,
        pairs: ['in-turn@2 in-turn@3'],
        strayEnds: [end],
      });
      expect(pair(['note@1', 'in-turn@2', 'in-turn@3', end], { inTurn: false })).toEqual({ ...NONE, strayEnds: [end] });
    }
  });

  test('are not paired under #LNTYPE 2, and still keep the objects at their place out', () => {
    expect(pair(['note@1', 'in-turn@2', 'note@2', 'lnobj@3'], { inTurn: false })).toEqual({
      ...NONE,
      strayEnds: ['lnobj@3'],
    });
  });
});

describe('end objects', () => {
  test('end the ordinary object before them', () => {
    expect(pair(['note@1', 'note@2', 'lnobj@3', 'note@4', 'end@5'])).toEqual({
      ...NONE,
      pairs: ['note@2 lnobj@3', 'note@4 end@5'],
    });
  });

  test('without a note to end are left over', () => {
    expect(pair(['lnobj@1', 'note@2', 'end@3', 'end@4']).strayEnds).toEqual(['lnobj@1', 'end@4']);
  });

  test('#LNOBJ without a note to end is one the next #LNOBJ ends, as in LR2', () => {
    expect(pair(['lnobj@1', 'lnobj@2', 'lnobj@3', 'note@4', 'lnobj@5'])).toEqual({
      ...NONE,
      pairs: ['lnobj@1 lnobj@2', 'note@4 lnobj@5'],
      strayEnds: ['lnobj@1', 'lnobj@3'],
    });
    expect(pair(['note@1', 'lnobj@2', 'lnobj@3', 'lnobj@4'])).toEqual({
      ...NONE,
      pairs: ['note@1 lnobj@2', 'lnobj@3 lnobj@4'],
      strayEnds: ['lnobj@3'],
    });
    expect(pair(['lnobj@1', 'in-turn@2', 'in-turn@3', 'lnobj@4']).pairs).toEqual(['in-turn@2 in-turn@3']);
  });

  test('#LNOBJ without a note to end is none that another end object ends', () => {
    expect(pair(['lnobj@1', 'end@2', 'lnobj@3'])).toEqual({ ...NONE, strayEnds: ['lnobj@1', 'end@2', 'lnobj@3'] });
  });

  test('only #LNOBJ ends the note of a 5x object, as the next object of the lane', () => {
    expect(pair(['in-turn@1', 'lnobj@2', 'in-turn@3'])).toEqual({
      ...NONE,
      pairs: ['in-turn@1 lnobj@2'],
      open: 'in-turn@3',
    });
    expect(pair(['in-turn@1', 'end@2', 'in-turn@3'])).toEqual({
      ...NONE,
      pairs: ['in-turn@1 in-turn@3'],
      strayEnds: ['end@2'],
    });
    expect(pair(['in-turn@1', 'note@2', 'lnobj@3', 'in-turn@4']).pairs).toEqual([
      'note@2 lnobj@3',
      'in-turn@1 in-turn@4',
    ]);
  });
});

describe('ordinary objects at one place', () => {
  test('give way to the one of the last line', () => {
    expect(pair(['note@1/0', 'note@2/1', 'lnobj@2/0', 'lnobj@3/0']).pairs).toEqual(['note@2/1 lnobj@3/0']);
    expect(pair(['note@1/0', 'note@2/0', 'lnobj@2/1']).pairs).toEqual(['note@1/0 lnobj@2/1']);
  });

  test('give way to one whose line is known, and all count when none is', () => {
    expect(pair(['note@1', 'note@2/0', 'lnobj@2']).pairs).toEqual([]);
    expect(pair(['note@1', 'lnobj@2', 'note@2', 'lnobj@3']).pairs).toEqual(['note@1 lnobj@2', 'note@2 lnobj@3']);
  });

  test('sound at the release of a note that a KaleidBeat end object ends there, whatever the line order', () => {
    for (const orders of ['01', '10']) {
      const [end, note] = [`end@2/${orders[0]}`, `note@2/${orders[1]}`];
      expect(pair(['note@1/0', end, note])).toEqual({
        ...NONE,
        pairs: [`note@1/0 ${end}`],
        endSounds: [`${end} ${note}`],
      });
    }
  });
});
