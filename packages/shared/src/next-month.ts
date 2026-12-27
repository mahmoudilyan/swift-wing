export function monthOf(at: Date) {
  return `${at.toISOString().slice(0, 7)}-01`;
}

export function monthAfter(month: string) {
  const start = new Date(`${month}T00:00:00Z`);
  start.setUTCMonth(start.getUTCMonth() + 1);
  return monthOf(start);
}

export function lastDayOf(month: string) {
  const end = new Date(`${monthAfter(month)}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - 1);
  return end.toISOString().slice(0, 10);
}
