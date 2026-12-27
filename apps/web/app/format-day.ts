function createFormat(options: Intl.DateTimeFormatOptions) {
  const format = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' });
  return (day: string) => format.format(new Date(day));
}

export const formatDay = createFormat({ day: 'numeric', month: 'long' });
export const formatMonth = createFormat({ month: 'long' });
export const formatFullDay = createFormat({ day: 'numeric', month: 'short', year: 'numeric' });
