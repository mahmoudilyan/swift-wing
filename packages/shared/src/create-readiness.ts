type ReadinessOptions = {
  checks: Record<string, () => Promise<unknown>>;
  report: (check: string, error: unknown) => void;
  limitMs?: number;
  restMs?: number;
  now?: () => number;
};

function giveUpAfter(limitMs: number) {
  const { promise, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    reject(new Error(`No answer within ${limitMs} ms`));
  }, limitMs);
  return {
    promise,
    cancel: () => {
      clearTimeout(timer);
    },
  };
}

export function createReadiness({
  checks,
  report,
  limitMs = 3000,
  restMs = 5000,
  now = Date.now,
}: ReadinessOptions): () => Promise<boolean> {
  let last: { at: number; answer: Promise<boolean> } | undefined;

  async function passes(name: string, check: () => Promise<unknown>) {
    const limit = giveUpAfter(limitMs);
    try {
      await Promise.race([check(), limit.promise]);
      return true;
    } catch (error) {
      report(name, error);
      return false;
    } finally {
      limit.cancel();
    }
  }

  async function runChecks() {
    const results = await Promise.all(
      Object.entries(checks).map(([name, check]) => passes(name, check)),
    );
    return results.every(Boolean);
  }

  return () => {
    if (last === undefined || now() - last.at >= restMs) {
      last = { at: now(), answer: runChecks() };
    }
    return last.answer;
  };
}
