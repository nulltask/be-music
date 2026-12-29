import { describe, expect, test } from 'vite-plus/test';
import { parseBMS, parseChart, resolveBMSControlFlow } from '../index.ts';

describe('the headers of a chart’s own video', () => {
  test('are kept in fields of their own', () => {
    const { bms, metadata } = parseBMS(
      ['#VIDEOFILE op.avi', '#VIDEOf/s 29.97', '#VIDEODLY 12', '#VIDEOCOLORS 16', '#MOVIE end roll.mpg'].join('\n'),
    );
    expect(bms).toMatchObject({
      videoFile: 'op.avi',
      videoFPS: 29.97,
      videoDelay: 12,
      videoColors: 16,
      movie: 'end roll.mpg',
    });
    expect(metadata.extras).toEqual({});
  });

  test('ignore a value they cannot have, and the last line that has one wins', () => {
    const { bms } = parseBMS(
      ['#VIDEOf/s 15', '#videoF/S\t30', '#VIDEOf/s 0', '#VIDEOf/s', '#VIDEODLY -3', '#VIDEOCOLORS none'].join('\n'),
    );
    expect(bms.videoFPS).toBe(30);
    expect(bms).not.toHaveProperty('videoDelay');
    expect(bms).not.toHaveProperty('videoColors');
  });

  test('only #VIDEOf/s has a slash in its name', () => {
    const { bms, metadata } = parseBMS('#VIDEOf/sec 30\n#VIDEOf 30\n#MOVIE/x a.mpg');
    expect(bms).not.toHaveProperty('videoFPS');
    expect(bms).not.toHaveProperty('movie');
    expect(metadata.extras).toEqual({ VIDEOF: '30' });
  });

  test('take part in control flow', () => {
    const chart = parseBMS(
      ['#VIDEOf/s 15', '#RANDOM 2', '#IF 2', '#VIDEOf/s 60', '#MOVIE b.mpg', '#ENDIF', '#ENDRANDOM'].join('\n'),
    );
    expect(resolveBMSControlFlow(chart, { random: () => 0 }).bms).toMatchObject({ videoFPS: 15 });
    expect(resolveBMSControlFlow(chart, { random: () => 0.9 }).bms).toMatchObject({ videoFPS: 60, movie: 'b.mpg' });
  });

  test('survive Be-Music JSON, which does not read them from `extras`', () => {
    const fields = { videoFile: 'op.avi', videoFPS: 24, videoDelay: 0, videoColors: 8, movie: 'b.mpg' };
    const chart = parseBMS('#VIDEOFILE op.avi\n#VIDEOf/s 24\n#VIDEODLY 0\n#VIDEOCOLORS 8\n#MOVIE b.mpg');
    expect(parseChart(JSON.stringify(chart), 'json').bms).toMatchObject(fields);

    const extras = { VIDEODLY: '3', VIDEOCOLORS: '16', MOVIE: 'c.mpg' };
    const other = parseBMS('#TITLE other');
    other.metadata.extras = extras;
    const read = parseChart(JSON.stringify(other), 'json');
    for (const field of ['videoDelay', 'videoColors', 'movie']) expect(read.bms).not.toHaveProperty(field);
    expect(read.metadata.extras).toEqual(extras);
  });
});
