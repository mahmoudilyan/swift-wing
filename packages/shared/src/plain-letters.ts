type TextParts = {
  hidden: RegExp;
  marks: RegExp;
  afterLetter: RegExp;
  others: RegExp;
  isUneven: RegExp;
};

const latinAndArabic = /^[\u0300-\u036f -~\u060c\u061b\u061f\u0621-\u063a\u0640-\u0669]*$/;
const plainMarks = /[\u0300-\u036f\u064b-\u065f]/g;
const fast: TextParts = {
  hidden: plainMarks,
  marks: plainMarks,
  afterLetter: /([a-zA-Z\u0621-\u063a\u0640-\u064a])[\s_-]+/g,
  others: /[^a-zA-Z0-9\u0621-\u063a\u0640-\u064a\u0660-\u0669]+/g,
  isUneven: /[^a-zA-Z0-9\u0621-\u063a\u0640-\u064a\u0660-\u0669 ]| {2}/,
};
const ofEveryLanguage: TextParts = {
  hidden: /[\p{Cf}\p{M}]/gu,
  marks: /\p{M}/gu,
  afterLetter: /(\p{L})[\s_-]+/gu,
  others: /[^\p{L}\p{N}]+/gu,
  isUneven: /[^\p{L}\p{N} ]| {2}/u,
};

export function findTextParts(normalized: string): TextParts {
  return latinAndArabic.test(normalized) ? fast : ofEveryLanguage;
}
