import { readHtmlText } from '@swift-wing/shared';

export type Anchor = { url: URL; inner: string };

const mostAnchors = 3000;
const longestInner = 5000;

function readAddress(tag: string) {
  const [, double, single, bare] =
    /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(tag) ?? [];
  return readHtmlText(double ?? single ?? bare ?? '');
}

export function readAnchors(html: string, base: string): Anchor[] {
  return html
    .split(/<a(?=\s)/i)
    .slice(1, mostAnchors + 1)
    .flatMap((part) => {
      const start = part.indexOf('>');
      const address = readAddress(part.slice(0, start + 1));
      const url = address === '' ? null : URL.parse(address, base);
      if (url === null || !['http:', 'https:'].includes(url.protocol)) {
        return [];
      }
      url.hash = '';
      const end = part.search(/<\/a\s*>/i);
      const inner = part.slice(start + 1, end === -1 ? undefined : end).slice(0, longestInner);
      return [{ url, inner }];
    });
}
