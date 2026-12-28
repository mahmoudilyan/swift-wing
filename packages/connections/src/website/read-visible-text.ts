const hiddenTags = ['script', 'style', 'noscript', 'template', 'svg'] as const;

function findHiddenTag(source: string, start: number) {
  return hiddenTags.find((tag) => source.startsWith(tag, start + 1));
}

export function readVisibleText(html: string) {
  const source = html.toLowerCase();
  const parts: string[] = [];
  let position = 0;
  while (position < html.length) {
    const start = source.indexOf('<', position);
    if (start === -1) {
      parts.push(html.slice(position));
      break;
    }
    parts.push(html.slice(position, start));
    const tag = findHiddenTag(source, start);
    const closing = tag === undefined ? '>' : `</${tag}`;
    const end = source.indexOf(closing, start + 1);
    if (end === -1) {
      break;
    }
    position = end + (tag === undefined ? 1 : closing.length);
    if (tag !== undefined) {
      const last = source.indexOf('>', position);
      position = last === -1 ? html.length : last + 1;
    }
  }
  return parts.join(' ').replaceAll(/\s+/g, ' ').trim();
}
