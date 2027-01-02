export type Moments = { now: Date; timeZone: string };

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const dayMs = 24 * hourMs;

function createReader(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  return (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
}

function describeDay(at: Date, { now, timeZone }: Moments, monthLength?: number) {
  const read = createReader(at, timeZone);
  const year = read('year');
  const day = `${read('day')} ${read('month').slice(0, monthLength)}`;
  return year === createReader(now, timeZone)('year') ? day : `${day} ${year}`;
}

export function describeLongDay(at: string, moments: Moments) {
  return describeDay(new Date(at), moments);
}

export function describeShortDay(at: string, moments: Moments) {
  return describeDay(new Date(at), moments, 3);
}

export function describeAge(at: string, moments: Moments) {
  const age = moments.now.getTime() - new Date(at).getTime();
  if (age < minuteMs) {
    return 'Just now';
  }
  if (age >= dayMs) {
    return describeShortDay(at, moments);
  }
  const [count, unit] =
    age < hourMs ? [Math.floor(age / minuteMs), 'minute'] : [Math.floor(age / hourMs), 'hour'];
  return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
}

export function describeFullDay(at: Date, timeZone: string) {
  const read = createReader(at, timeZone);
  return `${read('day')} ${read('month')} ${read('year')}`;
}

function startOfDay(at: Date, timeZone: string) {
  return Date.parse(`${describeFullDay(at, timeZone)} 00:00 UTC`);
}

export function describeTomorrow({ now, timeZone }: Moments) {
  return describeFullDay(new Date(startOfDay(now, timeZone) + dayMs), 'UTC');
}

export function describeMoment(at: string, moments: Moments) {
  const { now, timeZone } = moments;
  const moment = new Date(at);
  const read = createReader(moment, timeZone);
  const time = `${read('hour')}:${read('minute')}`;
  const days = Math.round((startOfDay(now, timeZone) - startOfDay(moment, timeZone)) / dayMs);
  const nearDay = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : undefined;
  return `${nearDay ?? describeShortDay(at, moments)}, ${time}`;
}

export function describeDailyTime(minute: number, { now, timeZone }: Moments) {
  const at = new Date(now);
  at.setUTCHours(0, minute, 0, 0);
  const read = createReader(at, timeZone);
  return `Every day at ${read('hour')}:${read('minute')}`;
}
