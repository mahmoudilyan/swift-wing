import { defineSignal, proxyActivities, setHandler } from '@temporalio/workflow';
import type { PeopleSearchActivities } from './people-search-activities.ts';

const longestMs = 60_000;

const { failSearch, finishSearch } = proxyActivities<PeopleSearchActivities>({
  startToCloseTimeout: '10 seconds',
  retry: { maximumAttempts: 5 },
});

function openCounting(endsAt: number) {
  const leftMs = Math.max(1000, endsAt - Date.now());
  return proxyActivities<PeopleSearchActivities>({
    startToCloseTimeout: leftMs,
    scheduleToCloseTimeout: leftMs,
    retry: { initialInterval: '1 second', maximumInterval: '10 seconds' },
  });
}

export async function peopleSearch(searchId: string): Promise<void> {
  setHandler(defineSignal('look'), () => undefined);
  const endsAt = Date.now() + longestMs;
  let isNobody = false;
  try {
    isNobody = (await openCounting(endsAt).countPeople(searchId)) === 'nobody';
  } catch {
    await failSearch(searchId);
  }
  if (!isNobody) {
    return;
  }
  try {
    await openCounting(endsAt).findGuiltyRule(searchId);
  } catch {
    await finishSearch(searchId);
  }
}
