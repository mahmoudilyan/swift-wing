import type { LeafStep, WorkflowStart } from './workflow-definition.ts';

export type Schedule = Pick<Extract<WorkflowStart, { type: 'schedule' }>, 'every' | 'time'>;
export type WaitUntil = Extract<LeafStep, { type: 'wait' }>['until'];

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;
const longestGapDays = 63;

const unitMs = { minutes: minuteMs, hours: 60 * minuteMs, days: dayMs } as const;

function readLocal(at: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(at);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(
    read('year'),
    read('month') - 1,
    read('day'),
    read('hour'),
    read('minute'),
    read('second'),
  );
}

function findFirstReaching(local: number, timeZone: string, from: number, to: number) {
  let before = from;
  let reached = to;
  while (reached - before > 1000) {
    const middle = Math.floor((before + reached) / 2000) * 1000;
    if (readLocal(middle, timeZone) >= local) {
      reached = middle;
    } else {
      before = middle;
    }
  }
  return reached;
}

function toInstant(local: number, timeZone: string) {
  const candidates = [local - dayMs, local + dayMs]
    .map((near) => local - (readLocal(near, timeZone) - near))
    .toSorted((left, right) => left - right);
  const exact = candidates.find((candidate) => readLocal(candidate, timeZone) === local);
  const [first = local, last = local] = candidates;
  return exact ?? findFirstReaching(local, timeZone, first, last);
}

function readMinutes(time: string) {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

function matchesDay({ every }: Schedule, day: Date) {
  if (every.unit === 'day') {
    return true;
  }
  if (every.unit === 'week') {
    return day.getUTCDay() === every.weekday % 7;
  }
  const tomorrow = new Date(day.getTime() + dayMs);
  return every.day === 'last' ? tomorrow.getUTCDate() === 1 : day.getUTCDate() === every.day;
}

function* listTimes(schedule: Schedule, timeZone: string, near: Date, direction: 1 | -1) {
  const today = Math.floor(readLocal(near.getTime(), timeZone) / dayMs) * dayMs;
  for (let days = -1; days <= longestGapDays; days += 1) {
    const day = today + direction * days * dayMs;
    if (matchesDay(schedule, new Date(day))) {
      yield new Date(toInstant(day + readMinutes(schedule.time) * minuteMs, timeZone));
    }
  }
}

export function findNextTime(schedule: Schedule, timeZone: string, after: Date) {
  for (const time of listTimes(schedule, timeZone, after, 1)) {
    if (time > after) {
      return time;
    }
  }
  return undefined;
}

export function findLatestTime(schedule: Schedule, timeZone: string, at: Date) {
  for (const time of listTimes(schedule, timeZone, at, -1)) {
    if (time <= at) {
      return time;
    }
  }
  return undefined;
}

export function findWaitEnd(until: WaitUntil, enteredAt: Date, timeZone: string) {
  if (until.kind === 'duration') {
    return new Date(enteredAt.getTime() + until.amount * unitMs[until.unit]);
  }
  if (until.kind === 'date') {
    const local = Date.parse(`${until.date}T00:00:00Z`) + readMinutes(until.time) * minuteMs;
    return new Date(toInstant(local, timeZone));
  }
  const weekly = { every: { unit: 'week', weekday: until.weekday }, time: until.time } as const;
  return findNextTime(weekly, timeZone, enteredAt) ?? enteredAt;
}
