import { strongKeyKinds } from './lead-keys.ts';
import type { LeadKey } from './lead-keys.ts';

export type LeadKeyIndex<Owner> = {
  add: (owner: Owner, keys: readonly LeadKey[]) => void;
  merge: (from: Owner, into: Owner) => void;
  findByStrongKey: (keys: readonly LeadKey[]) => Owner[];
  find: (keys: readonly LeadKey[]) => Owner | undefined;
  findByWeakKey: (keys: readonly LeadKey[]) => Owner[];
};

function isStrong({ kind }: LeadKey) {
  return strongKeyKinds.includes(kind);
}

function toText({ kind, key }: LeadKey) {
  return `${kind} ${key}`;
}

export function createLeadKeyIndex<Owner>(): LeadKeyIndex<Owner> {
  const ownersByKey = new Map<string, Set<Owner>>();
  const keysByOwner = new Map<Owner, LeadKey[]>();

  const ownersOf = (key: LeadKey) => [...(ownersByKey.get(toText(key)) ?? [])];

  function add(owner: Owner, keys: readonly LeadKey[]) {
    const owned = keysByOwner.get(owner) ?? [];
    keysByOwner.set(owner, owned);
    for (const key of keys) {
      const owners = ownersByKey.get(toText(key)) ?? new Set();
      if (!owners.has(owner)) {
        ownersByKey.set(toText(key), owners.add(owner));
        owned.push(key);
      }
    }
  }

  function findByStrongKey(keys: readonly LeadKey[]) {
    return [...new Set(keys.filter(isStrong).flatMap(ownersOf))];
  }

  function disagrees(owner: Owner, keys: readonly LeadKey[]) {
    const owned = keysByOwner.get(owner) ?? [];
    return keys.some((key) => isStrong(key) && owned.some(({ kind }) => kind === key.kind));
  }

  const weakOwnersOf = (keys: readonly LeadKey[]) =>
    keys.filter((key) => !isStrong(key)).flatMap(ownersOf);

  return {
    add,
    merge(from, into) {
      const keys = keysByOwner.get(from) ?? [];
      keysByOwner.delete(from);
      for (const key of keys) {
        ownersByKey.get(toText(key))?.delete(from);
      }
      add(into, keys);
    },
    findByStrongKey,
    find(keys) {
      if (ownersByKey.size === 0) {
        return undefined;
      }
      const [sameByStrongKey] = findByStrongKey(keys);
      return sameByStrongKey ?? weakOwnersOf(keys).find((owner) => !disagrees(owner, keys));
    },
    findByWeakKey: (keys) => [
      ...new Set(weakOwnersOf(keys).filter((owner) => !disagrees(owner, keys))),
    ],
  };
}
