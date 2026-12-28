import { randomUUID } from 'node:crypto';
import {
  claimSiteChecks,
  deliverNextChange,
  hideRowValues,
  releaseSiteChecks,
  saveSiteCheck,
  seedSiteChecks,
} from '@swift-wing/database';
import type { CheckSite, SiteCheck } from '@swift-wing/shared';
import type { AreaContext, Job } from '../areas/area-activities.ts';
import { nudgeAutomations } from '../automations/signal-automations.ts';
import { checkInTurn } from './check-in-turn.ts';
import type { FindHost } from './check-in-turn.ts';

export type CheckWebsitesOptions = Pick<
  AreaContext,
  'database' | 'log' | 'now' | 'signalWithStart'
> & { checkSite: CheckSite; findHost: FindHost };

const claimedAtOnce = 20;
const checkedAtOnce = 5;
const checkingMs = 35_000;
const deliveringMs = 10_000;
const claimLastsMs = 2 * 60_000;

export function createCheckWebsites(options: CheckWebsitesOptions): Job {
  const { checkSite, database, findHost, log, now, signalWithStart } = options;

  async function readSite(domain: string): Promise<SiteCheck | null> {
    try {
      return await checkSite(domain);
    } catch (error) {
      log('warn', 'A website could not be checked', { reason: describeCause(error) });
      return null;
    }
  }

  async function checkBatch(round: string, isOver: () => boolean) {
    const at = now();
    const domains = await claimSiteChecks(database, {
      ...{ at, round, limit: claimedAtOnce },
      until: new Date(at.getTime() + claimLastsMs),
    });
    const checked = new Set<string>();
    try {
      await checkInTurn(domains, {
        ...{ atOnce: checkedAtOnce, findHost, isOver },
        check: async (domain) => {
          const check = await readSite(domain);
          await saveSiteCheck(database, { domain, round, check, at: now() });
          checked.add(domain);
        },
      });
    } finally {
      const left = domains.filter((domain) => !checked.has(domain));
      await releaseSiteChecks(database, { round, domains: left });
    }
    return domains.length;
  }

  async function checkAll() {
    const endsAt = Date.now() + checkingMs;
    const isOver = () => Date.now() >= endsAt;
    const round = randomUUID();
    await seedSiteChecks(database, { at: now() });
    while (!isOver()) {
      if ((await checkBatch(round, isOver)) < claimedAtOnce) {
        return;
      }
    }
  }

  async function deliverAll() {
    const failedIds: string[] = [];
    const endsAt = Date.now() + deliveringMs;
    let started = 0;
    while (Date.now() < endsAt) {
      const change = await deliverNextChange(database, { at: now(), exceptIds: failedIds });
      if (change.status === 'none') {
        return started;
      }
      if (change.status === 'refused') {
        const { checked, lost, technology } = change;
        log('error', 'Too many websites lost the same tool at once, so nobody is told', {
          ...{ technology, lost, checked },
        });
        continue;
      }
      started += change.started;
      for (const error of change.errors) {
        failedIds.push(change.changeId);
        log('error', 'A change of a website could not be turned into a signal', {
          reason: hideRowValues(error),
        });
      }
    }
    return started;
  }

  return async () => {
    try {
      await checkAll();
    } finally {
      if ((await deliverAll()) > 0) {
        await nudgeAutomations(signalWithStart);
      }
    }
  };
}

function describeCause(error: unknown) {
  return error instanceof Error ? error.name : 'unknown';
}
