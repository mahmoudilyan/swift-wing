import { randomUUID } from 'node:crypto';
import { findJobs } from '@swift-wing/connections';
import {
  claimCareersPages,
  deliverNextCareersPost,
  hideRowValues,
  listCheckableSignals,
  noteSourceKnows,
  releaseCareersPage,
  saveCareersLook,
  seedCareersPages,
} from '@swift-wing/database';
import type { CareersClaim } from '@swift-wing/database';
import { webPagePriceMicros } from '@swift-wing/enrichment';
import { dayMs } from '@swift-wing/shared';
import type { CareersAnswer, CareersJob } from '@swift-wing/shared';
import type { AreaContext, Job } from '../areas/area-activities.ts';
import { nudgeAutomations } from '../automations/signal-automations.ts';
import { askTreg, readRetryMs } from './ask-treg-activities.ts';
import { createJobSource } from './job-source-activities.ts';
import type { JobSourceContext, SourceKnowledge } from './job-source-activities.ts';
import { findNextDay } from './read-job-posts.ts';
import { createSourceBudget } from './source-budget.ts';

export type CheckCareersPagesOptions = JobSourceContext &
  Pick<AreaContext, 'readCareers' | 'signalWithStart'>;
type Look = CareersClaim & { claimId: string };
type LookResult = 'done' | 'source_failed';

const claimedAtOnce = 10;
const readAtOnce = 5;
const checkingMs = 30_000;
const deliveringMs = 10_000;
const claimLastsMs = 3 * 60_000;
const lookEveryMs = 7 * dayMs;
const askSourceEveryMs = 30 * dayMs;
const retryAfterMs = 60 * 60_000;

export function createCheckCareersPages(options: CheckCareersPagesOptions): Job {
  const { database, log, now, readCareers, signalWithStart, treg } = options;
  const { knowsCompany } = createJobSource(options);
  const { askSource } = createSourceBudget(options);
  const inTime = (ms: number) => new Date(now().getTime() + ms);

  async function askWhetherKnown({
    askedSourceAt,
    claimId,
    domain,
    isKnownToSource,
  }: Look): Promise<SourceKnowledge> {
    const at = now();
    const isRecent =
      askedSourceAt !== null && at.getTime() - askedSourceAt.getTime() < askSourceEveryMs;
    if (isKnownToSource !== null && isRecent) {
      return { status: isKnownToSource ? 'known' : 'unknown' };
    }
    const knowledge = await knowsCompany(domain);
    if (knowledge.status !== 'failed') {
      const isKnown = knowledge.status === 'known';
      await noteSourceKnows(database, { claimId, domain, at, isKnownToSource: isKnown });
    }
    return knowledge;
  }

  async function readWithSource(url: string): Promise<CareersJob[] | Date> {
    const idempotencyKey = randomUUID();
    const asked = await askSource({ source: 'careers_page', micros: webPagePriceMicros }, () =>
      askTreg(() => treg.readWebPage({ url, idempotencyKey })),
    );
    if (asked.status === 'limit_reached') {
      return findNextDay(now());
    }
    const { answer } = asked;
    if (answer.kind === 'found') {
      return findJobs(answer.value, url);
    }
    return inTime(answer.kind === 'not_found' ? lookEveryMs : readRetryMs(answer, dayMs));
  }

  async function save(look: Look, { jobs, url }: Extract<CareersAnswer, { state: 'read' }>) {
    const { claimId, domain } = look;
    const found = jobs.length > 0 ? jobs : await readWithSource(url);
    if (found instanceof Date) {
      await releaseCareersPage(database, { claimId, domain, nextCheckAt: found, url });
      return;
    }
    const at = now();
    const nextCheckAt = inTime(lookEveryMs);
    await saveCareersLook(database, { claimId, domain, at, url, jobs: found, nextCheckAt });
  }

  async function lookAt(look: Look): Promise<LookResult> {
    const { claimId, domain, url } = look;
    const place = { claimId, domain };
    const knowledge = await askWhetherKnown(look);
    if (knowledge.status !== 'unknown') {
      const hasFailed = knowledge.status === 'failed';
      const nextCheckAt = inTime(hasFailed ? knowledge.retryAfterMs : askSourceEveryMs);
      await releaseCareersPage(database, { ...place, nextCheckAt });
      return hasFailed ? 'source_failed' : 'done';
    }
    const answer = await readCareers({ domain, url });
    switch (answer.state) {
      case 'waiting':
        await releaseCareersPage(database, { ...place, nextCheckAt: inTime(answer.waitMs) });
        break;
      case 'read':
        await save(look, answer);
        break;
      default:
        await releaseCareersPage(database, {
          ...{ ...place, nextCheckAt: inTime(lookEveryMs), lookedAt: now() },
          ...(answer.state === 'no_page' ? { url: null } : {}),
        });
    }
    return 'done';
  }

  async function lookSafely(look: Look) {
    try {
      return await lookAt(look);
    } catch (error) {
      log('error', 'A careers page could not be checked', { reason: hideRowValues(error) });
      const { claimId, domain } = look;
      await releaseCareersPage(database, { claimId, domain, nextCheckAt: inTime(retryAfterMs) });
      return 'done';
    }
  }

  async function lookAtBatch(signalIds: readonly string[], endsAt: number) {
    const claimId = randomUUID();
    const at = now();
    const until = inTime(claimLastsMs);
    const claimed = await claimCareersPages(database, {
      ...{ at, until, claimId, signalIds, limit: claimedAtOnce },
    });
    const waiting = claimed.map((page) => ({ ...page, claimId }));
    let mayGoOn = claimed.length === claimedAtOnce;
    const takeTurns = async () => {
      for (let look = waiting.shift(); look !== undefined; look = waiting.shift()) {
        if (Date.now() >= endsAt) {
          await releaseCareersPage(database, { claimId, domain: look.domain, nextCheckAt: at });
        } else if ((await lookSafely(look)) === 'source_failed') {
          mayGoOn = false;
        }
      }
    };
    await Promise.all(Array.from({ length: readAtOnce }, takeTurns));
    return mayGoOn;
  }

  async function lookAtAll() {
    const at = now();
    const checkable = await listCheckableSignals(database, { kind: 'job_posted', at });
    const signalIds = checkable.map(({ signalId }) => signalId);
    if (signalIds.length === 0) {
      return;
    }
    await seedCareersPages(database, { at, signalIds });
    const endsAt = Date.now() + checkingMs;
    let mayGoOn = true;
    while (mayGoOn && Date.now() < endsAt) {
      mayGoOn = await lookAtBatch(signalIds, endsAt);
    }
  }

  async function deliverAll() {
    const endsAt = Date.now() + deliveringMs;
    const failedIds: string[] = [];
    let started = 0;
    while (Date.now() < endsAt) {
      const post = await deliverNextCareersPost(database, { at: now(), exceptIds: failedIds });
      if (post.status === 'none') {
        return started;
      }
      started += post.started;
      for (const error of post.errors) {
        failedIds.push(post.postId);
        log('error', 'A job of a careers page could not be turned into a signal', {
          reason: hideRowValues(error),
        });
      }
    }
    return started;
  }

  return async () => {
    try {
      await lookAtAll();
    } finally {
      if ((await deliverAll()) > 0) {
        await nudgeAutomations(signalWithStart);
      }
    }
  };
}
