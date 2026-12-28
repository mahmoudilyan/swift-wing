import { formatMoment } from '@swift-wing/shared';

export type Clock = { now: Date; timeZone?: string | undefined };

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;

function readZone(timeZone: string | undefined) {
  return timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function splitMoment(at: string, { now, timeZone }: Clock) {
  const zone = readZone(timeZone);
  const moment = formatMoment(new Date(at), { now, timeZone: zone });
  const [today] = formatMoment(now, { now, timeZone: zone }).split(', ');
  const [day = '', time = ''] = moment.split(', ');
  return { moment, day, time, isToday: day === today };
}

export function formatWhen(at: string, clock: Clock) {
  const passed = clock.now.getTime() - Date.parse(at);
  if (passed < minuteMs) {
    return 'just now';
  }
  if (passed < hourMs) {
    const minutes = Math.floor(passed / minuteMs);
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  }
  const { day, isToday, time } = splitMoment(at, clock);
  return isToday ? `${time} today` : day;
}

export function formatNext(at: string, clock: Clock) {
  if (Date.parse(at) <= clock.now.getTime()) {
    return 'in a moment';
  }
  const { isToday, moment, time } = splitMoment(at, clock);
  return isToday ? `at ${time} today` : moment;
}
