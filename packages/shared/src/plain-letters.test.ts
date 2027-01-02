import { expect, test } from 'vitest';
import { readCell } from './agreement-answer.ts';
import { foldDigits } from './agreement-date.ts';
import { createWordFinder, matchWords } from './agreement-words.ts';
import { foldText } from './lead-values.ts';
import { findTextParts } from './plain-letters.ts';

const everyLetter = Array.from({ length: 0x1_10_00 }, (_, code) => String.fromCodePoint(code));
const ofEveryLanguage = findTextParts('ж');

test('the short patterns for Latin and Arabic say the same as those for every language', () => {
  const plain = everyLetter.filter((letter) => findTextParts(letter) !== ofEveryLanguage);
  expect(plain).toEqual(expect.arrayContaining(['a', 'Z', '7', ' ', '-', 'ع', 'ـ', '\u064e', '٣']));
  for (const letter of plain) {
    const { afterLetter, hidden, marks, others } = findTextParts(letter);
    for (const text of [letter, `${letter} -b`, `a${letter}${letter}`]) {
      const name = `${text} ${letter.codePointAt(0)?.toString(16)}`;
      expect(text.replaceAll(hidden, '+'), name).toBe(text.replaceAll(ofEveryLanguage.hidden, '+'));
      expect(text.replaceAll(marks, '+'), name).toBe(text.replaceAll(ofEveryLanguage.marks, '+'));
      expect(text.replaceAll(others, '+'), name).toBe(text.replaceAll(ofEveryLanguage.others, '+'));
      expect(text.replaceAll(afterLetter, '$1+'), name).toBe(
        text.replaceAll(ofEveryLanguage.afterLetter, '$1+'),
      );
    }
  }
});

test('letters of other languages and hidden signs keep the full patterns', () => {
  for (const text of ['Größe', 'ж', '東京', 'a\u200fb', 'a\u00adb', 'پ', 'a\u00a0b', 'a\nb']) {
    expect(findTextParts(text), text).toBe(ofEveryLanguage);
  }
  expect(foldText('Größe – Ärzte, نَعَم')).toBe('große arzte نعم');
});

test('the quick word finder finds the same words as one pattern', () => {
  const names = ['no لا off', '*رفض* withdr* *الغ[ايىت]* opt_out*'];
  const pattern = matchWords(...names);
  const find = createWordFinder(...names);
  const texts = [
    ...['no', 'nobody', 'a no', 'noon', 'لا', 'ولا', 'الا', 'رفض', 'يرفضون', 'تم رفضه امس'],
    ...['withdrew', 'not withdrawn', 'الغاء', 'تم الغيت', 'الغ', 'opt out', 'opt outs', 'opted'],
    ...['', 'off', 'office', 'kickoff'],
  ];
  for (const text of texts) {
    expect(find(text), text).toBe(pattern.test(text));
  }
  expect(texts.filter(find)).toContain('يرفضون');
  const onlyWords = createWordFinder('no off');
  expect([onlyWords('a tick box'), onlyWords('no')]).toEqual([false, true]);
});

function readCellSlowly(value: string) {
  return foldDigits(value)
    .normalize('NFKD')
    .replaceAll(/[\p{Cf}\p{M}]/gu, '')
    .replaceAll(/(\p{L})[\s_-]+/gu, '$1 ')
    .trim()
    .toLowerCase();
}

function foldSlowly(value: string) {
  return value
    .normalize('NFKD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

test('folding skips only steps that change nothing', () => {
  const pieces = [' ', '  ', '-', '_', '\t', '\u00a0', '.', 'B', 'é', 'ع', 'َ', '٣', '7', 'ж'];
  const numbers = Array.from({ length: pieces.length ** 3 }, (_, index) => index);
  for (const number of numbers) {
    const [first, second, third] = [
      number,
      number / pieces.length,
      number / pieces.length ** 2,
    ].map((one) => pieces[Math.floor(one) % pieces.length] ?? '');
    const text = `x${first}${second}a${third}`;
    expect(foldText(text), JSON.stringify(text)).toBe(foldSlowly(text));
    expect(readCell(text), JSON.stringify(text)).toBe(readCellSlowly(text));
  }
});
