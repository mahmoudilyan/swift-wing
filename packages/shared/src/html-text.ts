const namedCharacters = new Map([
  ['amp', '&'],
  ['nbsp', ' '],
  ['quot', '"'],
  ['apos', "'"],
  ['lt', '<'],
  ['gt', '>'],
]);
const lastCharacter = 0x10_ff_ff;
const firstHalfCharacter = 0xd8_00;
const lastHalfCharacter = 0xdf_ff;

function isWholeCharacter(code: number) {
  const isHalf = code >= firstHalfCharacter && code <= lastHalfCharacter;
  return code > 0 && code <= lastCharacter && !isHalf;
}

function readCharacter(whole: string, name: string) {
  if (!name.startsWith('#')) {
    return namedCharacters.get(name.toLowerCase()) ?? whole;
  }
  const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
  return isWholeCharacter(code) ? String.fromCodePoint(code) : '';
}

export function readHtmlText(html: string) {
  return html
    .replaceAll(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replaceAll(/<!--[\s\S]*?-->/g, ' ')
    .replaceAll(/<[^<>]*>/g, ' ')
    .replaceAll(/&(#x[\da-f]{1,8}|#\d{1,8}|[a-z]{2,8});/gi, readCharacter)
    .replaceAll(/\s+/g, ' ')
    .trim();
}
