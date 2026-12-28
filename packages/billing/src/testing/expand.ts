import type { FakeStore } from './fake-store.ts';

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null;
}

function findObject(store: FakeStore, id: string): unknown {
  const maps: ReadonlyMap<string, object>[] = [
    store.methods,
    store.invoices,
    store.intents,
    store.subscriptions,
  ];
  return maps.map((map) => map.get(id)).find((found) => found !== undefined) ?? id;
}

function expandPath(store: FakeStore, value: unknown, [key, ...rest]: readonly string[]) {
  if (Array.isArray(value)) {
    for (const item of value) {
      expandPath(store, item, key === undefined ? [] : [key, ...rest]);
    }
    return;
  }
  if (key === undefined || !isObject(value)) {
    return;
  }
  const child = value[key];
  if (typeof child === 'string') {
    value[key] = structuredClone(findObject(store, child));
  }
  expandPath(store, value[key], rest);
}

export function expand(store: FakeStore, answer: object, paths: readonly string[]): object {
  const copy = structuredClone(answer);
  for (const path of paths) {
    expandPath(store, copy, path.split('.'));
  }
  return copy;
}
