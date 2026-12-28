const minuteMs = 60_000;
const hourMs = 60 * minuteMs;

export function formatChanged(
  changedAt: Date,
  { now, timeZone }: { now: Date; timeZone: string | undefined },
) {
  const age = now.getTime() - changedAt.getTime();
  if (age < minuteMs) {
    return 'Just now';
  }
  if (age < hourMs) {
    return `${Math.floor(age / minuteMs)} min ago`;
  }
  const format = (date: Date, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-GB', { ...options, timeZone }).format(date);
  const day = { day: 'numeric', month: 'numeric', year: 'numeric' } as const;
  if (format(changedAt, day) === format(now, day)) {
    return format(changedAt, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }
  const isThisYear = format(changedAt, { year: 'numeric' }) === format(now, { year: 'numeric' });
  const month = format(changedAt, { month: 'short' }).slice(0, 3);
  const date = `${format(changedAt, { day: 'numeric' })} ${month}`;
  return isThisYear ? date : `${date} ${format(changedAt, { year: 'numeric' })}`;
}
