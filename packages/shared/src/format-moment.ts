const minuteMs = 60_000;

function readParts(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  return (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
}

export function formatMoment(at: Date, { now, timeZone }: { now: Date; timeZone: string }) {
  const read = readParts(at, timeZone);
  const year = read('year');
  const month = read('month').slice(0, 3);
  const date = `${read('day')} ${month}`;
  const time = `${read('hour')}:${read('minute')}`;
  return year === readParts(now, timeZone)('year')
    ? `${date}, ${time}`
    : `${date} ${year}, ${time}`;
}

export function formatLookupTime(milliseconds: number) {
  const tenths = Math.round(milliseconds / 100);
  if (tenths < 600) {
    return `${(tenths / 10).toFixed(1)} s`;
  }
  const seconds = Math.round(milliseconds / 1000);
  return `${String(Math.floor(seconds / (minuteMs / 1000)))} min ${String(seconds % 60)} s`;
}
