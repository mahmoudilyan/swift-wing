export function createLimit(mostAtOnce: number) {
  const waiting: (() => void)[] = [];
  let running = 0;

  return async <Value>(work: () => Promise<Value>): Promise<Value> => {
    if (running >= mostAtOnce) {
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
      });
    } else {
      running += 1;
    }
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next === undefined) {
        running -= 1;
      } else {
        next();
      }
    }
  };
}
