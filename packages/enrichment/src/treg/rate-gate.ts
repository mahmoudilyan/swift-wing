type Limit = { count: number; windowMs: number; isForBackground?: boolean };
type Turn = { at: number; isBackground: boolean };

export type RateGate = {
  takeTurn: (endpointId: string, isBackground: boolean) => Promise<number>;
};

const second = 1000;
const minute = 60 * second;
const longestWaitMs = 5 * second;

const limitsByProvider: ReadonlyMap<string, readonly Limit[]> = new Map([
  [
    'dropleads',
    [
      { count: 60, windowMs: minute },
      { count: 40, windowMs: minute, isForBackground: true },
    ],
  ],
  [
    'hunter',
    [
      { count: 10, windowMs: second },
      { count: 400, windowMs: minute },
    ],
  ],
  ['blitzapi', [{ count: 8, windowMs: second }]],
  ['aiark', [{ count: 4, windowMs: second }]],
  ['theirstack', [{ count: 4, windowMs: second }]],
  [
    'hirebase',
    [
      { count: 90, windowMs: minute },
      { count: 40, windowMs: 20 * second },
    ],
  ],
  ['firecrawl', [{ count: 20, windowMs: minute }]],
  ['getleadsio', [{ count: 90, windowMs: minute }]],
]);

function findEarliestTime(turns: readonly Turn[], limit: Limit) {
  const counted =
    limit.isForBackground === true ? turns.filter(({ isBackground }) => isBackground) : turns;
  const oldest = counted.at(-limit.count);
  return counted.length < limit.count || oldest === undefined ? 0 : oldest.at + limit.windowMs;
}

export function createRateGate(
  now: () => Date,
  wait = (ms: number) =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    }),
): RateGate {
  const turnsByProvider = new Map<string, Turn[]>();

  return {
    takeTurn: async (endpointId, isBackground) => {
      const provider = endpointId.split('.')[0] ?? '';
      const limits = limitsByProvider.get(provider);
      if (limits === undefined) {
        return 0;
      }
      const time = now().getTime();
      const turns = (turnsByProvider.get(provider) ?? []).filter(({ at }) => at > time - minute);
      const at = Math.max(
        time,
        ...limits
          .filter((limit) => isBackground || limit.isForBackground !== true)
          .map((limit) => findEarliestTime(turns, limit)),
      );
      turnsByProvider.set(provider, turns);
      if (at - time > longestWaitMs) {
        return at - time;
      }
      turns.push({ at, isBackground });
      turns.sort((left, right) => left.at - right.at);
      if (at > time) {
        await wait(at - time);
      }
      return 0;
    },
  };
}
