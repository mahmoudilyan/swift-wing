import type { FakeAccount, FakeAudiences } from './fake-audiences.ts';
import type { FakeSignIns } from './fake-sign-ins.ts';

export type FakeAdContext = {
  signIns: FakeSignIns;
  audiences: FakeAudiences;
  accounts: { list: readonly FakeAccount[] };
  now: () => Date;
};

export function readPage<Item>(items: readonly Item[], start: number, count: number) {
  const next = start + count;
  return { page: items.slice(start, next), next: next < items.length ? String(next) : undefined };
}
