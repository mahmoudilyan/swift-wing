import type { Page } from './fetch-page.ts';

type Group = { agents: string[]; rules: { isAllowed: boolean; pattern: string }[] };

const ownName = 'swiftwingbot';

function readLines(text: string) {
  return text.split(/\r?\n|\r/).flatMap((line) => {
    const [rule = ''] = line.split('#');
    const colon = rule.indexOf(':');
    return colon === -1
      ? []
      : [{ name: rule.slice(0, colon).trim().toLowerCase(), value: rule.slice(colon + 1).trim() }];
  });
}

function readGroups(text: string) {
  const groups: Group[] = [];
  let isNaming = false;
  for (const { name, value } of readLines(text)) {
    if (name === 'user-agent') {
      if (!isNaming) {
        groups.push({ agents: [], rules: [] });
      }
      groups.at(-1)?.agents.push(value.toLowerCase());
      isNaming = true;
    } else if (name === 'allow' || name === 'disallow') {
      groups.at(-1)?.rules.push({ isAllowed: name === 'allow', pattern: value });
      isNaming = false;
    }
  }
  return groups;
}

function findParts(text: string, parts: readonly string[]) {
  let from = 0;
  for (const part of parts) {
    const found = text.indexOf(part, from);
    if (found === -1) {
      return undefined;
    }
    from = found + part.length;
  }
  return from;
}

function covers(pattern: string, path: string) {
  const isWhole = pattern.endsWith('$');
  const [start = '', ...parts] = (isWhole ? pattern.slice(0, -1) : pattern).split('*');
  if (pattern === '' || !path.startsWith(start)) {
    return false;
  }
  const rest = path.slice(start.length);
  const last = isWhole ? parts.pop() : '';
  if (last === undefined) {
    return rest === '';
  }
  const from = findParts(rest, parts);
  return from !== undefined && rest.length - last.length >= from && rest.endsWith(last);
}

export function allowsPath({ status, text }: Pick<Page, 'status' | 'text'>, path: string) {
  if (status < 200 || status >= 300) {
    return status >= 400 && status < 500 && status !== 429;
  }
  const groups = readGroups(text);
  const own = groups.filter(({ agents }) => agents.includes(ownName));
  const chosen = own.length > 0 ? own : groups.filter(({ agents }) => agents.includes('*'));
  const [strongest] = chosen
    .flatMap(({ rules }) => rules)
    .filter(({ pattern }) => covers(pattern, path))
    .toSorted(
      (left, right) =>
        right.pattern.length - left.pattern.length ||
        Number(right.isAllowed) - Number(left.isAllowed),
    );
  return strongest?.isAllowed ?? true;
}
