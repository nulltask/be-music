import { zipSync } from 'fflate';
import { expect, test } from 'vite-plus/test';
import { zipModifiedTimes } from '../src/drafts/modified-time.ts';
import { zipDatingOf } from './upload-dating.ts';

test("an upload bundle carries each file's time, which the Registry reads back with its offset", () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const dates = {
    'a.bms': '2008-05-01T21:30:13+09:00',
    'b.wav': '2024-12-31T23:59:58-05:00',
    'c.ogg': '1975-06-01T12:00:00+00:00',
  };
  const zip = zipSync({
    ...Object.fromEntries(
      Object.entries(dates).map(([path, date]) => [path, [bytes, { level: 0, ...zipDatingOf(date) }]]),
    ),
    'undated.txt': [bytes, { level: 0, ...zipDatingOf(undefined) }],
  });
  // A clock unlike two of them: only the bundle can give the offsets back. A time before DOS's range keeps its
  // instant, read on the Registry's clock.
  expect(Object.fromEntries(zipModifiedTimes(zip, () => 0))).toEqual(dates);
});
