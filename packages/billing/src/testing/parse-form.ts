export type Form = { [key: string]: Form | string | undefined };

type Fields = Map<string, Fields | string>;

function openLevel(fields: Fields, key: string): Fields {
  const existing = fields.get(key);
  if (typeof existing === 'object') {
    return existing;
  }
  const level: Fields = new Map();
  fields.set(key, level);
  return level;
}

function toForm(fields: Fields): Form {
  return Object.fromEntries(
    [...fields].map(([key, value]) => [key, typeof value === 'string' ? value : toForm(value)]),
  );
}

export function parseForm(text: string): Form {
  const form: Fields = new Map();
  for (const [name, value] of new URLSearchParams(text)) {
    const keys = name.replaceAll(']', '').split('[');
    const last = keys.pop() ?? '';
    keys.reduce(openLevel, form).set(last, value);
  }
  return toForm(form);
}

export function readText(form: Form | undefined, ...path: string[]) {
  let level: Form | string | undefined = form;
  for (const key of path) {
    level = typeof level === 'object' ? level[key] : undefined;
  }
  return typeof level === 'string' ? level : undefined;
}

export function readNumber(form: Form, ...path: string[]) {
  const text = readText(form, ...path);
  return text === undefined || text === '' ? undefined : Number(text);
}

export function readList(form: Form, key: string): string[] {
  const list = form[key];
  return typeof list === 'object'
    ? Object.values(list).filter((value) => typeof value === 'string')
    : [];
}
