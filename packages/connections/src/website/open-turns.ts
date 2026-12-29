import { setTimeout as sleep } from 'node:timers/promises';
import type { SitePace, SiteWait } from '@swift-wing/shared';
import type { PageRequest } from './fetch-page.ts';
import { findNetwork } from './find-network.ts';

export type Turns = Required<Pick<PageRequest, 'enter' | 'signal'>> & {
  close: () => void;
  noteAnswer: () => Promise<void>;
  notePause: (retryAfterMs: number | null) => Promise<void>;
  noteRefusal: () => Promise<void>;
  readAddresses: () => readonly string[];
  readNetwork: () => string | undefined;
  readWait: () => SiteWait | undefined;
};

const longestWaitMs = 30_000;

export function openTurns(pace: SitePace | undefined, timeoutMs: number): Turns {
  const deadline = new AbortController();
  const entered = new Set<string>();
  let addresses: readonly string[] = [];
  let network: string | undefined;
  let wait: SiteWait | undefined;
  let leftMs = timeoutMs;
  let startedAt = Date.now();
  const expire = () => {
    deadline.abort();
  };
  let timer = setTimeout(expire, leftMs);

  function stopClock() {
    clearTimeout(timer);
    leftMs -= Date.now() - startedAt;
  }

  function startClock() {
    startedAt = Date.now();
    timer = setTimeout(expire, Math.max(0, leftMs));
  }

  async function claim(wanted: string, claimTurn: SitePace['claim']) {
    let waitedMs = 0;
    for (;;) {
      const turn = await claimTurn(wanted);
      if (turn.isMine) {
        entered.add(wanted);
        return true;
      }
      const { isPaused, waitMs } = turn;
      if (entered.size === 0 || isPaused || waitedMs + waitMs > longestWaitMs) {
        const missed = { wasRefused: false, hasAnsweredOthers: false };
        wait = { state: 'waiting', network: wanted, waitMs, isPaused, ...missed };
        return false;
      }
      await sleep(waitMs);
      waitedMs += waitMs;
    }
  }

  async function notePause(retryAfterMs: number | null) {
    if (pace !== undefined && network !== undefined) {
      const paused = await pace.notePause(network, retryAfterMs);
      wait = { state: 'waiting', network, isPaused: true, wasRefused: true, ...paused };
    }
  }

  return {
    signal: deadline.signal,
    readAddresses: () => addresses,
    readNetwork: () => network,
    readWait: () => wait,
    close: () => {
      clearTimeout(timer);
    },
    async enter(host: string, found: readonly string[]) {
      addresses = found;
      network = findNetwork(host, found);
      if (pace === undefined || entered.has(network)) {
        return true;
      }
      stopClock();
      try {
        return await claim(network, pace.claim);
      } finally {
        startClock();
      }
    },
    async noteAnswer() {
      if (network !== undefined) {
        await pace?.noteAnswer(network);
      }
    },
    notePause,
    async noteRefusal() {
      if (pace === undefined || network === undefined) {
        return;
      }
      const { isWholeNetwork } = await pace.noteRefusal(network);
      if (isWholeNetwork) {
        await notePause(null);
      }
    },
  };
}
