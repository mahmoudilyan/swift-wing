type Paid = { calls: readonly { costMicros: number; key: string | null }[] };

export const people = (
  count: number,
  company = (index: number) => `company-${String(index)}.example`,
) =>
  Array.from(
    { length: count },
    (_, index) =>
      [
        `Ada ${String.fromCharCode(97 + (index % 26))}${'x'.repeat(index % 7)}son`,
        company(index),
      ] as const,
  );

export function sumCosts({ calls }: Paid) {
  return calls.reduce((total, { costMicros }) => total + costMicros, 0);
}

export function findPaidTwice({ calls }: Paid) {
  const keys = calls.filter(({ costMicros }) => costMicros > 0).map(({ key }) => key);
  return keys.filter((key, index) => keys.indexOf(key) !== index);
}
