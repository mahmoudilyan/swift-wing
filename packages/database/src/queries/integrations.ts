import { integrationActivitySchema, integrationUseSchema } from '@swift-wing/shared';
import type { IntegrationActivity, IntegrationSite, IntegrationUse } from '@swift-wing/shared';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../create-database.ts';
import { sites } from '../schema/index.ts';

type Reader = Pick<Database, 'execute'>;
type Owner = { workspaceId: string };

const connectedSteps = sql`'$.** ? (@.type == "send_to_hubspot" || @.type == "post_to_slack" || @.type == "call_webhook" || (@.type == "if_else" && exists (@.rules[*] ? (@.field.kind == "hubspot"))))'::jsonpath`;

const nameIntegration = sql`case step ->> 'type'
  when 'send_to_hubspot' then 'hubspot'
  when 'if_else' then 'hubspot'
  when 'post_to_slack' then 'slack'
  else 'webhook'
end`;

const usesSchema = z.array(integrationUseSchema.extend({ address: z.string().nullable() }));

export async function listIntegrationUses(
  database: Reader,
  { workspaceId }: Owner,
): Promise<{ uses: IntegrationUse[]; addressCount: number }> {
  const { rows } = await database.execute(sql`
    with steps as (
      select
        ${nameIntegration} as integration,
        case when signal.id is null then 'workflow' else 'signal' end as kind,
        coalesce(signal.id, workflow.id) as id,
        coalesce(signal.name, workflow.name) as name,
        nullif(step ->> 'url', '') as address
      from workflows workflow
      join workflow_versions version
        on version.workflow_id = workflow.id and version.number = workflow.current_version
      left join tracked_signals signal
        on signal.workspace_id = workflow.workspace_id
        and signal.workflow_id = workflow.id
        and signal.deleted_at is null
        and signal.detached_at is null
      cross join lateral jsonb_path_query(version.definition, ${connectedSteps}) step
      where workflow.workspace_id = ${workspaceId} and workflow.deleted_at is null
    ), audience_uses as (
      select distinct
        target.platform::text as integration, 'audience' as kind, audience.id, audience.name,
        null as address
      from audience_targets target
      join audiences audience on audience.id = target.audience_id
      where target.workspace_id = ${workspaceId}
        and target.removed_at is null
        and audience.deleted_at is null
    ), meeting_uses as (
      select 'calendly' as integration, 'signal' as kind, id, name, null as address
      from tracked_signals
      where workspace_id = ${workspaceId}
        and kind = 'meeting'
        and enabled_since is not null
        and deleted_at is null
    ), customer_uses as (
      select 'hubspot' as integration, 'signal' as kind, id, name, null as address
      from tracked_signals
      where workspace_id = ${workspaceId}
        and leave_out_customers
        and enabled_since is not null
        and deleted_at is null
    )
    select distinct * from (
      select * from steps
      union all select * from audience_uses
      union all select * from meeting_uses
      union all select * from customer_uses
    ) every_use
    order by kind, name, id, address
  `);
  const found = usesSchema.parse(rows);
  const uses = new Map(
    found.map(({ integration, kind, id, name }) => [
      `${integration} ${id}`,
      { integration, kind, id, name },
    ]),
  );
  return {
    uses: [...uses.values()],
    addressCount: new Set(found.flatMap(({ address }) => address ?? [])).size,
  };
}

const activitySchema = z.array(
  integrationActivitySchema.extend({
    lastSentAt: z.coerce
      .date()
      .nullable()
      .transform((at) => at?.toISOString() ?? null),
  }),
);

export async function listIntegrationActivity(
  database: Reader,
  { workspaceId, since }: Owner & { since: Date },
): Promise<IntegrationActivity[]> {
  const from = since.toISOString();
  const { rows } = await database.execute(sql`
    with steps as (
      select distinct
        workflow.id as workflow_id,
        (step ->> 'id')::uuid as step_id,
        ${nameIntegration} as integration
      from workflows workflow
      join workflow_versions version on version.workflow_id = workflow.id
      cross join lateral jsonb_path_query(version.definition, ${connectedSteps}) step
      where workflow.workspace_id = ${workspaceId}
    ), single_sends as (
      select steps.integration, send.answered_at
      from steps
      join workflow_step_results result
        on result.workflow_id = steps.workflow_id and result.step_id = steps.step_id
      join workflow_sends send on send.step_result_id = result.id
      where send.status = 'sent' and send.answered_at >= ${from}
    ), group_sends as (
      select steps.integration, send.answered_at
      from steps
      join workflow_digests digest
        on digest.workflow_id = steps.workflow_id and digest.step_id = steps.step_id
      join workflow_sends send on send.digest_id = digest.id
      where send.status = 'sent' and send.answered_at >= ${from}
    ), failures as (
      select steps.integration, count(*)::int as failed
      from steps
      join workflow_step_results result
        on result.workflow_id = steps.workflow_id and result.step_id = steps.step_id
      where result.status = 'failed' and result.finished_at >= ${from}
      group by steps.integration
    ), sends as (
      select integration, count(*)::int as sent, max(answered_at) as last_sent_at
      from (select * from single_sends union all select * from group_sends) every_send
      group by integration
    )
    select
      coalesce(sends.integration, failures.integration) as integration,
      coalesce(sends.sent, 0) as sent,
      coalesce(failures.failed, 0) as failed,
      sends.last_sent_at as "lastSentAt"
    from sends full join failures on failures.integration = sends.integration
    union all
    select
      target.platform::text,
      coalesce(sum(sync.added_count), 0)::int,
      count(*) filter (where sync.status = 'failed')::int,
      max(sync.finished_at) filter (where sync.status <> 'failed')
    from audience_targets target
    join audience_syncs sync on sync.target_id = target.id
    where target.workspace_id = ${workspaceId} and sync.started_at >= ${from}
    group by target.platform
    union all
    select 'calendly', count(*)::int, 0, max(created_at)
    from calendly_messages
    where workspace_id = ${workspaceId} and created_at >= ${from}
    having count(*) > 0
    order by 1
  `);
  return activitySchema.parse(rows);
}

export async function listIntegrationSites(
  database: Pick<Database, 'select'>,
  { workspaceId }: Owner,
): Promise<IntegrationSite[]> {
  const found = await database
    .select({ id: sites.id, domain: sites.domain, lastVisitAt: sites.lastVisitAt })
    .from(sites)
    .where(and(eq(sites.workspaceId, workspaceId), isNull(sites.deletedAt)))
    .orderBy(asc(sites.domain));
  return found.map((site) => ({ ...site, lastVisitAt: site.lastVisitAt?.toISOString() ?? null }));
}
