export type Form = { [key: string]: Form | string | undefined };

function isUnsafe(key: string) {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

export function parseForm(text: string): Form {
  const form: Form = {};
  for (const [name, value] of new URLSearchParams(text)) {
    const keys = name.replaceAll(']', '').split('[');
    if (keys.some((key) => isUnsafe(key))) {
      continue;
    }
    const last = keys.pop() ?? '';
    let level = form;
    for (const key of keys) {
      const existing = level[key];
      const next: Form = typeof existing === 'object' ? existing : {};
      level[key] = next;
      level = next;
    }
    level[last] = value;
  }
  return form;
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
