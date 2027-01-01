const extension = /(\d)\s*(?:;ext=|#|x|ext(?:ension)?\.?)[ :]*(?!00)\d{1,7}#?$/i;

function toPlainDigit(character: string) {
  let point = character.codePointAt(0) ?? 0;
  let steps = 0;
  while (/\p{Nd}/u.test(String.fromCodePoint(point - 1))) {
    point -= 1;
    steps += 1;
  }
  return String(steps % 10);
}

const plainNumber = /^[\d +().-]*$/;

export function cleanPhoneText(value: string) {
  if (plainNumber.test(value)) {
    return value.trim();
  }
  return value
    .replaceAll(/(?!\d)\p{Nd}/gu, toPlainDigit)
    .replaceAll(/\p{Cf}/gu, '')
    .replaceAll(/[\p{Pd}\u2212]/gu, '-')
    .replaceAll(/\p{Zs}/gu, ' ')
    .replaceAll('＋', '+')
    .trim()
    .replace(extension, '$1');
}
