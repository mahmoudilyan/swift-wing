import { randomUUID } from 'node:crypto';
import {
  claimFundingStories,
  deliverNextRound,
  hideRowValues,
  listCheckableSignals,
  listWatchingSignals,
  readSignalRoom,
  releaseFundingStory,
  saveStoryAnswer,
} from '@swift-wing/database';
import type { CheckableSignal, StoryClaim } from '@swift-wing/database';
import { agreeOnAmount, confirmRound, dayMs } from '@swift-wing/shared';
import type { AreaContext, Job } from '../areas/area-activities.ts';
import { nudgeAutomations } from '../automations/signal-automations.ts';
import { deliverInTime } from './deliver-in-time.ts';
import { createFundingSource } from './funding-source-activities.ts';
import type { JobSourceContext } from './job-source-activities.ts';
import { findNextDay } from './read-job-posts.ts';
import { takeTurns } from './take-turns.ts';

export type ConfirmFundingOptions = JobSourceContext & Pick<AreaContext, 'signalWithStart'>;
type Claimed = { claimId: string; story: StoryClaim };

const claimedAtOnce = 6;
const askedAtOnce = 3;
const askingMs = 20_000;
const claimLastsMs = 3 * 60_000;
const oldestNewsMs = 30 * dayMs;
const askAgainAfterMs = 3 * dayMs;
const retryAfterMs = 60 * 60_000;

function mayTake(
  { enabledSince, settings }: CheckableSignal,
  { amounts, firstPublishedAt }: StoryClaim,
) {
  if (settings.kind !== 'funding_raised' || enabledSince > firstPublishedAt) {
    return false;
  }
  const { amountFrom } = settings;
  return (
    amountFrom === null ||
    amounts.length === 0 ||
    amounts.some((amount) => amount >= amountFrom || agreeOnAmount(amount, amountFrom))
  );
}

export function createConfirmFunding(options: ConfirmFundingOptions): Job {
  const { database, log, now, signalWithStart } = options;
  const { findRounds } = createFundingSource(options);
  const inTime = (ms: number) => new Date(now().getTime() + ms);

  async function isWanted(story: StoryClaim, checkable: readonly CheckableSignal[]) {
    const { domain } = story;
    const watching = await listWatchingSignals(database, { kind: 'funding_raised', domain });
    const ids = new Set(watching.map(({ id }) => id));
    for (const signal of checkable) {
      if (ids.has(signal.signalId) && mayTake(signal, story)) {
        const { companies, room } = await readSignalRoom(database, {
          ...{ signalId: signal.signalId, domains: [domain], at: now() },
        });
        if (companies.length > 0 && room > 0) {
          return true;
        }
      }
    }
    return false;
  }

  async function confirm({ claimId, story }: Claimed, checkable: readonly CheckableSignal[]) {
    const { attempts, domain, id: storyId, timesAsked } = story;
    const place = { claimId, storyId };
    if (!(await isWanted(story, checkable))) {
      await releaseFundingStory(database, { ...place, nextAskAt: findNextDay(now()) });
      return 'done';
    }
    const idempotencyKey = `${storyId}-${String(attempts)}`;
    const reply = await findRounds({ companyDomain: domain, idempotencyKey });
    if (reply.status === 'limit_reached') {
      await releaseFundingStory(database, { ...place, nextAskAt: findNextDay(now()) });
      return 'source_failed';
    }
    if (reply.status === 'failed' && !reply.wasPaid) {
      const nextAskAt = inTime(reply.retryAfterMs);
      await releaseFundingStory(database, { ...place, nextAskAt, isNewAttempt: true });
      return 'source_failed';
    }
    const at = now();
    const events = reply.status === 'answered' ? reply.items : [];
    const round = confirmRound(story, events, at) ?? null;
    const nextAskAt = round === null && timesAsked === 0 ? inTime(askAgainAfterMs) : null;
    await saveStoryAnswer(database, { ...place, at, round, nextAskAt });
    return reply.status === 'answered' ? 'done' : 'source_failed';
  }

  async function confirmSafely(claimed: Claimed, checkable: readonly CheckableSignal[]) {
    try {
      return await confirm(claimed, checkable);
    } catch (error) {
      log('error', 'A round in the news could not be confirmed', { reason: hideRowValues(error) });
      const { claimId, story } = claimed;
      const nextAskAt = inTime(retryAfterMs);
      await releaseFundingStory(database, { claimId, storyId: story.id, nextAskAt });
      return 'source_failed';
    }
  }

  async function confirmBatch(checkable: readonly CheckableSignal[], endsAt: number) {
    const claimId = randomUUID();
    const at = now();
    const stories = await claimFundingStories(database, {
      ...{ at, until: inTime(claimLastsMs), limit: claimedAtOnce, claimId },
      signalIds: checkable.map(({ signalId }) => signalId),
      publishedAfter: inTime(-oldestNewsMs),
    });
    const mayGoOn = await takeTurns(
      stories.map((story) => ({ claimId, story })),
      {
        ...{ atOnce: askedAtOnce, endsAt },
        work: (claimed) => confirmSafely(claimed, checkable),
        giveBack: ({ story }) =>
          releaseFundingStory(database, { claimId, storyId: story.id, nextAskAt: at }),
      },
    );
    return mayGoOn && stories.length === claimedAtOnce;
  }

  async function confirmAll() {
    const checkable = await listCheckableSignals(database, { kind: 'funding_raised', at: now() });
    const endsAt = Date.now() + askingMs;
    let mayGoOn = checkable.length > 0;
    while (mayGoOn && Date.now() < endsAt) {
      mayGoOn = await confirmBatch(checkable, endsAt);
    }
  }

  const deliverAll = () =>
    deliverInTime(log, 'A round could not be turned into a signal', (exceptIds) =>
      deliverNextRound(database, { at: now(), exceptIds }),
    );

  return async () => {
    try {
      await confirmAll();
    } finally {
      if ((await deliverAll()) > 0) {
        await nudgeAutomations(signalWithStart);
      }
    }
  };
}
