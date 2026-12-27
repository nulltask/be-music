/**
 * How a `<be-music-local-time>` reads its time: `minute` and `day` in the ISO-like style of tables (`2026-10-13 15:20`),
 * `relative` as how long ago it was (`3 days ago`) for 30 days and as that style's day after them, `date` and `datetime` in the page language's medium style (`13 Oct 2026, 15:20`). `recent`
 * reads a time within a week as relative (`3 days ago`) and an older one as a medium-style date, as lists show it.
 */
export type LocalTimePrecision = 'minute' | 'day' | 'relative' | 'recent' | 'date' | 'datetime';

const DAY_SECONDS = 86400;

/** `seconds` ago in the page's language: now, minutes, hours or days. */
function relativeText(locale: string, seconds: number): string {
  const relative = new Intl.RelativeTimeFormat(locale || undefined, { numeric: 'auto' });
  return seconds < 60
    ? relative.format(0, 'second')
    : seconds < 3600
      ? relative.format(-Math.floor(seconds / 60), 'minute')
      : seconds < DAY_SECONDS
        ? relative.format(-Math.floor(seconds / 3600), 'hour')
        : relative.format(-Math.floor(seconds / DAY_SECONDS), 'day');
}

/**
 * A time in the viewer's zone. The server renders UTC so a cached page reads the same everywhere; the browser shows
 * this instead, keeping the server's UTC text in the tooltip. `undefined` leaves an unreadable time to the server text.
 */
export function localTimePresentation(input: {
  dateTime: string;
  utc: string;
  precision: LocalTimePrecision;
  locale: string;
  timeZone: string;
  now: number;
}): { text: string; title: string } | undefined {
  const date = new Date(input.dateTime);
  if (!Number.isFinite(date.getTime())) return undefined;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: input.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const part = (name: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === name)!.value;
  const day = `${part('year')}-${part('month')}-${part('day')}`;
  const minute = `${day} ${part('hour')}:${part('minute')}`;
  const title = `${minute} ${input.timeZone} · ${input.utc}`;
  const seconds = Math.max(0, (input.now - date.getTime()) / 1000);
  if (input.precision === 'recent' && seconds < 7 * DAY_SECONDS)
    return { text: relativeText(input.locale, seconds), title };
  if (input.precision === 'date' || input.precision === 'datetime' || input.precision === 'recent') {
    const text = new Intl.DateTimeFormat(input.locale || undefined, {
      dateStyle: 'medium',
      timeStyle: input.precision === 'datetime' ? 'short' : undefined,
      timeZone: input.timeZone,
    }).format(date);
    return { text, title };
  }
  let text = input.precision === 'day' ? day : minute;
  if (input.precision === 'relative') text = seconds >= 30 * DAY_SECONDS ? day : relativeText(input.locale, seconds);
  return { text, title };
}
