import { expect, test } from 'vitest';
import { agreeOnAmount, findMoney, readDollars } from './money-in-text.ts';

test.each([
  ['Sarwa secures $40m in Series C', [40_000_000]],
  ['Tamara secures USD 400 million in financing', [400_000_000]],
  ['Noor raises US$1.5bn at $12 billion valuation', [1_500_000_000, 12_000_000_000]],
  ['Noor raises 75 million riyals', [20_000_000]],
  ['Noor closes AED 36.725m round', [10_000_000]],
  ['Noor raises $2,500,000', [2_500_000]],
  ['Noor gets a $40-million cheque', [40_000_000]],
  ['PayTabs Sets Sights on SeaPay Acquisition in SAR35M Fintech Move', [9_333_333]],
  ['Noor raises USD40M', [40_000_000]],
  ['Noor raises AED36.725m', [10_000_000]],
  ['Noor raises SR150 million', [40_000_000]],
  ['Noor raises KWD3M', []],
  ['Noor raises SARS40m', []],
  ['زينة تجمع 52 مليون دولار', [52_000_000]],
  ['سروة تجمع ٣٧٫٥ مليون ريال', [10_000_000]],
  ['Noor raises €10m', []],
  ['Noor raises S$10m and C$5m', []],
  ['نور تجمع 100 مليون جنيه', []],
  ['Noor raises 40m', []],
  ['talabat raises 2026 outlook again', []],
])('reads the US dollars in "%s"', (text, dollars) => {
  expect(readDollars(text)).toEqual(dollars);
});

test.each([
  ['Noor raises €10m', 1],
  ['Noor raises KWD3M', 1],
  ['Noor raises the least order to $50', 0],
  ['Noor raises 40m', 0],
])('sees money in "%s" in any currency, but no small change', (text, count) => {
  expect(findMoney(text)).toHaveLength(count);
});

test('two amounts agree when they are nearly the same', () => {
  expect(agreeOnAmount(40_000_000, 40_026_000)).toBe(true);
  expect(agreeOnAmount(1_100_000_000, 1_000_000_000)).toBe(true);
  expect(agreeOnAmount(40_000_000, 52_000_000)).toBe(false);
});
