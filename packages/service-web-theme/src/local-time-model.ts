/**
 * How a `<be-music-local-time>` reads its time: `minute`, `day` and `relative` in the ISO-like style of tables
 * (`2026-10-13 15:20`), `date` and `datetime` in the page language's medium style (`13 Oct 2026, 15:20`).
 */
export type LocalTimePrecision = 'minute' | 'day' | 'relative' | 'date' | 'datetime';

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
  if (input.precision === 'date' || input.precision === 'datetime') {
    const text = new Intl.DateTimeFormat(input.locale || undefined, {
      dateStyle: 'medium',
      timeStyle: input.precision === 'datetime' ? 'short' : undefined,
      timeZone: input.timeZone,
    }).format(date);
    return { text, title };
  }
  let text = input.precision === 'day' ? day : minute;
  if (input.precision === 'relative') {
    const seconds = Math.max(0, (input.now - date.getTime()) / 1000);
    if (seconds >= 30 * 86400) text = day;
    else {
      const relative = new Intl.RelativeTimeFormat(input.locale || undefined, { numeric: 'auto' });
      text =
        seconds < 60
          ? relative.format(0, 'second')
          : seconds < 3600
            ? relative.format(-Math.floor(seconds / 60), 'minute')
            : seconds < 86400
              ? relative.format(-Math.floor(seconds / 3600), 'hour')
              : relative.format(-Math.floor(seconds / 86400), 'day');
    }
  }
  return { text, title };
}
