import { setTimeout as sleep } from 'node:timers/promises';
import type { CheckSite, SiteCheck, SiteWait } from '@swift-wing/shared';

export type Website = { domain: string; network: string | null };
export type WebsiteLeft<Item extends Website> = {
  website: Item;
  wait: SiteWait | null;
  refusals: readonly SiteWait[];
};

type PaceOptions<Item extends Website> = {
  atOnce: number;
  checkSite: CheckSite;
  endsAt: number;
  isEnough?: () => boolean;
  onAnswer: (website: Item, check: SiteCheck) => Promise<void> | void;
  onProgress?: () => void;
};
type Queued<Item extends Website> = {
  website: Item;
  order: number;
  network: string | null;
  wait: SiteWait | null;
  refusals: SiteWait[];
};
type Lane = { readyAt: number; isBusy: boolean; isPaused: boolean };

const longestSilenceMs = 5000;

export async function checkInPace<Item extends Website>(
  websites: readonly Item[],
  options: PaceOptions<Item>,
): Promise<WebsiteLeft<Item>[]> {
  const { atOnce, checkSite, endsAt, isEnough, onAnswer, onProgress } = options;
  const queue: Queued<Item>[] = websites.map((website, order) => ({
    ...{ website, order, wait: null, refusals: [] },
    network: website.network,
  }));
  const lanes = new Map<string, Lane>();
  const active = new Set<Promise<void>>();
  const failures: unknown[] = [];
  let lastOrder = queue.length;

  const isOver = () => failures.length > 0 || Date.now() >= endsAt || isEnough?.() === true;
  const findLane = ({ network }: Queued<Item>) =>
    network === null ? undefined : lanes.get(network);

  function takeNext() {
    const place = queue.findIndex((queued) => {
      const lane = findLane(queued);
      return lane === undefined || (!lane.isBusy && lane.readyAt <= Date.now());
    });
    return place === -1 ? undefined : queue.splice(place, 1)[0];
  }

  function putBack(queued: Queued<Item>, wait: SiteWait) {
    const { isPaused, network, waitMs, wasRefused } = wait;
    const readyAt = Date.now() + waitMs;
    const known = lanes.get(network);
    if (isPaused || known?.isPaused !== true || known.readyAt < Date.now()) {
      lanes.set(network, { readyAt, isBusy: false, isPaused });
    }
    lastOrder += 1;
    queue.push({
      ...queued,
      ...{ network, wait },
      order: wasRefused ? lastOrder : queued.order,
      refusals: wasRefused ? [...queued.refusals, wait] : queued.refusals,
    });
    queue.sort((first, second) => first.order - second.order);
  }

  async function visit(queued: Queued<Item>) {
    const { network, website } = queued;
    if (network !== null) {
      lanes.set(network, { readyAt: 0, isBusy: true, isPaused: false });
    }
    try {
      const answer = await checkSite(website.domain);
      if (network !== null) {
        lanes.set(network, { readyAt: 0, isBusy: false, isPaused: false });
      }
      if (answer.state === 'waiting') {
        putBack(queued, answer);
      } else {
        await onAnswer(website, answer);
      }
    } catch (error) {
      failures.push(error);
    }
  }

  function startVisits() {
    while (active.size < atOnce && !isOver()) {
      const next = takeNext();
      if (next === undefined) {
        return;
      }
      const work: Promise<void> = visit(next).finally(() => active.delete(work));
      active.add(work);
    }
  }

  function findNextStart() {
    const starts = queue.flatMap((queued) => {
      const lane = findLane(queued);
      return lane === undefined || lane.isBusy || lane.isPaused ? [] : [lane.readyAt];
    });
    return Math.min(Number.POSITIVE_INFINITY, ...starts);
  }

  async function waitForChange(startAt: number) {
    const quiet = new AbortController();
    const waitMs = Math.min(longestSilenceMs, Math.max(1, startAt - Date.now()));
    const silence = sleep(waitMs, undefined, { signal: quiet.signal }).catch(() => undefined);
    await Promise.race([...active, silence]);
    quiet.abort();
  }

  for (;;) {
    onProgress?.();
    startVisits();
    const startAt = findNextStart();
    if (active.size === 0 && (isOver() || startAt >= endsAt)) {
      break;
    }
    await waitForChange(startAt);
  }
  if (failures.length > 0) {
    throw failures[0];
  }
  return queue.map((queued) => {
    const { refusals, wait, website } = queued;
    const lane = findLane(queued);
    const isPaused = lane?.isPaused === true;
    const waitMs = Math.max(0, (lane?.readyAt ?? 0) - Date.now());
    return { website, refusals, wait: wait && { ...wait, isPaused, waitMs } };
  });
}
