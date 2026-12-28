import type { technologyFacts } from '../schema/index.ts';

export type Fact = Omit<typeof technologyFacts.$inferSelect, 'domain' | 'technology'>;
export type FactChange = 'started' | 'stopped' | null;
export type NextFact = { fact: Fact; change: FactChange };

const dayMs = 24 * 60 * 60 * 1000;
export const surelyMissingAfterMs = 2 * dayMs;

type Seen = { isSeen: boolean; isBaseline: boolean; at: Date };

function readFirst({ isSeen, at }: Seen, episode: number): NextFact {
  return {
    fact: {
      ...{ isUsed: isSeen, episode, firstSeenAt: at, lastSeenAt: at },
      missingSince: isSeen ? null : at,
    },
    change: null,
  };
}

function readMissing(before: Fact, at: Date): NextFact {
  const missingSince = before.missingSince ?? at;
  const isStopped = at.getTime() - missingSince.getTime() >= surelyMissingAfterMs;
  return {
    fact: { ...before, missingSince, isUsed: !isStopped },
    change: isStopped ? 'stopped' : null,
  };
}

export function readNextFact(before: Fact | undefined, seen: Seen): NextFact {
  if (before === undefined || seen.isBaseline) {
    return readFirst(seen, (before?.episode ?? 0) + 1);
  }
  if (!seen.isSeen) {
    return before.isUsed ? readMissing(before, seen.at) : { fact: before, change: null };
  }
  const found = { ...before, lastSeenAt: seen.at, missingSince: null };
  return before.isUsed
    ? { fact: found, change: null }
    : {
        fact: { ...found, isUsed: true, episode: before.episode + 1, firstSeenAt: seen.at },
        change: 'started',
      };
}
