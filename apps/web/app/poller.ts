export type Poller = {
  ask: () => Promise<void>;
  start: () => void;
  stop: () => void;
};

type PollerOptions = {
  round: (signal: AbortSignal) => Promise<boolean>;
  readPause: () => number;
  onFailures?: (count: number) => void;
};

const retryPauses = [2000, 4000, 8000];
const longestRetryPause = 15_000;

export function createPoller({ onFailures, readPause, round }: PollerOptions): Poller {
  let failures = 0;
  let isStarted = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller = new AbortController();
  let running: Promise<void> | null = null;

  function plan() {
    clearTimeout(timer);
    if (isStarted) {
      const pause = failures === 0 ? readPause() : (retryPauses[failures - 1] ?? longestRetryPause);
      timer = setTimeout(() => void tick(), pause);
    }
  }

  async function runRound() {
    clearTimeout(timer);
    const { signal } = controller;
    const isAnswered = await round(signal);
    if (!signal.aborted) {
      failures = isAnswered ? 0 : failures + 1;
      onFailures?.(failures);
    }
  }

  async function ask() {
    while (running !== null) {
      await running;
    }
    running = runRound();
    await running;
    running = null;
    plan();
  }

  async function tick() {
    if (document.visibilityState === 'visible' && running === null) {
      await ask();
    }
  }

  const askAgain = () => void tick();

  return {
    ask,
    start: () => {
      isStarted = true;
      controller = new AbortController();
      document.addEventListener('visibilitychange', askAgain);
      plan();
    },
    stop: () => {
      isStarted = false;
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', askAgain);
    },
  };
}
