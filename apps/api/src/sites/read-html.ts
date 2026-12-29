export type ScriptTag = ReadonlyMap<string, string>;

const longestTag = 4000;
const mostUnendedTags = 100;
const attributePattern =
  /([^\s"'<>/=]{1,100})(?:\s{0,20}=\s{0,20}(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

export function removeHidden(html: string, start: string, end: string) {
  let rest = '';
  let position = 0;
  for (;;) {
    const from = html.indexOf(start, position);
    if (from === -1) {
      return rest + html.slice(position);
    }
    rest += html.slice(position, from);
    const to = html.indexOf(end, from + start.length);
    if (to === -1) {
      return rest;
    }
    position = to + end.length;
  }
}

function decodeAttribute(value: string) {
  return value.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');
}

function readAttributes(text: string): ScriptTag {
  return new Map(
    [...text.matchAll(attributePattern)].map(([, name = '', ...values]) => [
      name.toLowerCase(),
      decodeAttribute(values.join('')),
    ]),
  );
}

export function listTags(html: string, name: 'meta' | 'script'): ScriptTag[] {
  const tags: ScriptTag[] = [];
  const opening = new RegExp(`<${name}(?=[\\s/>])`, 'gi');
  let unendedTags = 0;
  for (let match = opening.exec(html); match !== null; match = opening.exec(html)) {
    const start = opening.lastIndex;
    const end = findTagEnd(html, start);
    if (end !== undefined) {
      tags.push(readAttributes(html.slice(start, end)));
      opening.lastIndex = end;
    } else if ((unendedTags += 1) > mostUnendedTags) {
      break;
    }
  }
  return tags;
}

function findTagEnd(html: string, start: number) {
  let quote = '';
  for (let index = start; index < Math.min(html.length, start + longestTag); index += 1) {
    const letter = html.charAt(index);
    if (quote === '' && letter === '>') {
      return index;
    }
    if (letter === quote) {
      quote = '';
    } else if (quote === '' && ['"', "'"].includes(letter)) {
      quote = letter;
    }
  }
  return undefined;
}
