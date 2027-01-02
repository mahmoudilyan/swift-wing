import { randomUUID } from 'node:crypto';
import { audienceDetailSchema, createdSchema, estimateSchema } from '@swift-wing/shared';
import type { AdPlatform, AudienceMatch, LeftOutGroup, TickNeeds } from '@swift-wing/shared';
import { areas, collectActivities } from '@swift-wing/workflows';
import { MockActivityEnvironment } from '@temporalio/testing';
import { expect } from 'vitest';
import { z } from 'zod';
import type { AdsWorkspace, openAdsApi } from './open-ads-api.ts';

export type ShownChoices = {
  listId: string | null;
  platforms: AdPlatform[];
  match?: AudienceMatch;
};
type NamedChoices = ShownChoices & { name?: string };
type Api = Pick<
  Awaited<ReturnType<typeof openAdsApi>>,
  'access' | 'database' | 'environment' | 'query'
>;
type PlannedTarget = {
  id: string;
  platform: AdPlatform;
  left_out: LeftOutGroup[];
  people: number;
};

const byEmail = { name: false, email: true, phone: false };
const startSchema = z.object({ status: z.literal('sync'), syncId: z.string() });
const plannedSchema = z.object({ status: z.literal('planned') });

export function tickEverything({ answers, hasGooglePeople, hasUsPeople }: TickNeeds) {
  return {
    answers: answers.map(({ how }) => how),
    ...{ usNotice: hasUsPeople, google: hasGooglePeople },
  };
}

export function createAudiencePlans({ access, database, environment, query }: Api) {
  const { audiences: activities } = collectActivities(areas, {
    ...{ database, dataSource: { mode: 'off' }, environment, signalDailyLimitMicros: 0 },
    checkSite: () => Promise.reject(new Error('No website may be read')),
    readCareers: () => Promise.reject(new Error('No website may be read')),
    ...{ log: () => undefined, now: access.now, signalWithStart: () => Promise.resolve(true) },
  });

  function runActivity(called: string, input: unknown) {
    const activity = activities[called];
    if (activity === undefined) {
      throw new Error(`There is no activity ${called}`);
    }
    return new MockActivityEnvironment().run(async (): Promise<unknown> => {
      const answered: unknown = await Reflect.apply(activity, undefined, [input]);
      return answered;
    });
  }

  async function readEstimate(
    { send }: AdsWorkspace,
    { listId, match = byEmail, platforms }: ShownChoices,
    audienceId?: string,
  ) {
    const request = { listId, match, platforms, ...(audienceId && { audienceId }) };
    const { body } = await send('POST', '/audiences/estimate', request);
    return estimateSchema.parse(body);
  }

  async function readNeeds(workspace: AdsWorkspace, shown: ShownChoices, id?: string) {
    return (await readEstimate(workspace, shown, id)).needs;
  }

  async function openAudience(
    workspace: AdsWorkspace,
    { listId, match = byEmail, name = 'Buyers', platforms }: NamedChoices,
  ) {
    for (const platform of platforms) {
      await workspace.connect(platform);
    }
    const input = { listId, match, name, platforms };
    const { body } = await workspace.send('POST', '/audiences', {
      ...input,
      requestId: randomUUID(),
    });
    const { id } = createdSchema.parse(body);
    const readTargets = () =>
      query<PlannedTarget>(
        `select id, platform, left_out, (select count(*)::int from audience_members
             where target_id = audience_targets.id and state = 'pending_add') as people
           from audience_targets where audience_id = $1 order by platform`,
        [id],
      );
    return {
      id,
      save: async (change: object) => {
        const saved = await workspace.send('POST', `/audiences/${id}/settings`, {
          ...input,
          ...change,
        });
        expect(saved.status).toBe(204);
      },
      plan: async () => {
        for (const target of await readTargets()) {
          const { syncId } = startSchema.parse(await runActivity('beginAudienceSync', target.id));
          plannedSchema.parse(
            await runActivity('planAudienceSync', { targetId: target.id, syncId }),
          );
        }
      },
      planned: async () => {
        const members = await query<{ identifiers: string[] }>(
          `select identifiers from audience_members where state = 'pending_add' and target_id in
             (select id from audience_targets where audience_id = $1)`,
          [id],
        );
        return members.flatMap(({ identifiers }) => identifiers).toSorted();
      },
      readTargets,
      reasons: async () =>
        (await readTargets()).map(({ left_out: groups }) => groups.map(({ reason }) => reason)),
      readPage: async () =>
        audienceDetailSchema.parse((await workspace.send('GET', `/audiences/${id}`)).body),
      unconfirmed: async () =>
        audienceDetailSchema.parse((await workspace.send('GET', `/audiences/${id}`)).body)
          .unconfirmed,
    };
  }

  return { openAudience, readEstimate, readNeeds };
}
