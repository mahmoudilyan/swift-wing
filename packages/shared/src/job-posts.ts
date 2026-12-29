export type JobText = { title: string; text: string };
export type JobRule = { words: readonly string[]; lookIn: 'title' | 'post' };
export type JobName = { domain: string; title: string; publishedOn: string };

export const remotePlace = 'Remote';
const dayMs = 24 * 60 * 60 * 1000;
const daysBeforeFirstMonday = 3;
const longestTitleKey = 200;

export function foldJobWords(value: string) {
  return value
    .normalize('NFKD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/(?<!\+)\+(?=[\p{L}\p{N}])/gu, ' ')
    .replaceAll(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim();
}

export function matchesJob({ text, title }: JobText, { lookIn, words }: JobRule) {
  const places = (lookIn === 'title' ? [title] : [title, text]).map(
    (place) => ` ${foldJobWords(place)} `,
  );
  return words
    .map(foldJobWords)
    .some((phrase) => phrase !== '' && places.some((place) => place.includes(` ${phrase} `)));
}

export function readJobKey({ domain, publishedOn, title }: JobName) {
  const day = Math.floor(Date.parse(publishedOn) / dayMs);
  const week = Math.floor((day + daysBeforeFirstMonday) / 7);
  return `${domain} ${String(week)} ${foldJobWords(title).slice(0, longestTitleKey)}`;
}
