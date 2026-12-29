import { randomUUID } from 'node:crypto';
import {
  claimSiteChecks,
  deliverNextChange,
  hideRowValues,
  postponeSiteCheck,
  releaseSiteChecks,
  saveSiteCheck,
  seedSiteChecks,
} from '@swift-wing/database';
import type { CheckSite, SiteAnswer, SiteCheck } from '@swift-wing/shared';
import type { AreaContext, Job } from '../areas/area-activities.ts';
import { createUnread } from '../companies/check-companies.ts';
import { nudgeAutomations } from '../automations/signal-automations.ts';
import { checkInPace } from '../websites/check-in-pace.ts';

export type CheckWebsitesOptions = Pick<
  AreaContext,
  'checkSite' | 'database' | 'log' | 'now' | 'signalWithStart'
>;

const claimedAtOnce = 20;
const checkedAtOnce = 5;
const checkingMs = 35_000;
const deliveringMs = 10_000;
const claimLastsMs = 2 * 60_000;

export function createCheckWebsites(options: CheckWebsitesOptions): Job {
  const { checkSite, database, log, now, signalWithStart } = options;

  async function checkBatch(round: string, endsAt: number) {
    const at = now();
    const domains = await claimSiteChecks(database, {
      ...{ at, round, limit: claimedAtOnce },
      until: new Date(at.getTime() + claimLastsMs),
    });
    const failed = new Set<string>();
    const checked = new Set<string>();
    const readSite: CheckSite = async (domain): Promise<SiteAnswer> => {
      try {
        return await checkSite(domain);
      } catch (error) {
        log('warn', 'A website could not be checked', { reason: describeCause(error) });
        failed.add(domain);
        return createUnread(now());
      }
    };
    const save = async ({ domain }: { domain: string }, check: SiteCheck) => {
      const isRead = !failed.has(domain);
      await saveSiteCheck(database, {
        ...{ domain, round, at: isRead ? check.checkedAt : now() },
        check: isRead ? check : null,
      });
      checked.add(domain);
    };
    try {
      const left = await checkInPace(
        domains.map((domain) => ({ domain, network: null })),
        { atOnce: checkedAtOnce, checkSite: readSite, endsAt, onAnswer: save },
      );
      for (const { wait, website } of left) {
        if (wait?.isPaused === true) {
          const until = new Date(now().getTime() + wait.waitMs);
          await postponeSiteCheck(database, { round, domain: website.domain, until });
          checked.add(website.domain);
        }
      }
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
      if ((await checkBatch(round, endsAt)) < claimedAtOnce) {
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
