const keptMs = 5 * 60_000;
const largestSize = 1000;

type Entry<Value> = { until: number; value: Value };

export function createAccountCache<Value>(now: () => Date) {
  const entries = new Map<string, Entry<Value>>();
  return async (connectionId: string, load: () => Promise<Value>): Promise<Value> => {
    const at = now().getTime();
    const known = entries.get(connectionId);
    if (known !== undefined && known.until > at) {
      return known.value;
    }
    const value = await load();
    entries.delete(connectionId);
    entries.set(connectionId, { until: at + keptMs, value });
    for (const oldest of [...entries.keys()].slice(0, -largestSize)) {
      entries.delete(oldest);
    }
    return value;
  };
}
