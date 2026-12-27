const numberFormat = new Intl.NumberFormat('en-US');

export function formatCount(count: number, noun: string) {
  return `${numberFormat.format(count)} ${noun}${count === 1 ? '' : 's'}`;
}
