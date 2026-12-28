import type { HubspotContactResult } from '@swift-wing/connections';
import { findDestination } from '@swift-wing/database';
import type { ClaimedStep } from '@swift-wing/database';
import { fillMapping } from '@swift-wing/shared';
import type { WorkflowStep } from '@swift-wing/shared';
import type { AutomationTools } from './automation-tools.ts';
import { delivered, readPlatformError, refused } from './delivery.ts';
import type { Delivery } from './delivery.ts';

type HubspotStep = Extract<WorkflowStep, { type: 'send_to_hubspot' }>;
type Contact = { connectionId: string; step: HubspotStep };

const labelsKeptMs = 5 * 60_000;

export function createSendToHubspot({ access, database, now }: AutomationTools) {
  const labels = new Map<string, { until: number; names: ReadonlyMap<string, string> }>();

  async function readLabels(connectionId: string) {
    const known = labels.get(connectionId);
    if (known !== undefined && known.until > now().getTime()) {
      return known.names;
    }
    const properties = await access.withAccessToken(connectionId, ({ accessToken }) =>
      requireHubspot().listContactProperties({ accessToken }),
    );
    const names = new Map(properties.map(({ name, label }) => [name, label]));
    labels.set(connectionId, { until: now().getTime() + labelsKeptMs, names });
    return names;
  }

  function requireHubspot() {
    const { hubspot } = access.platforms;
    if (hubspot === undefined) {
      throw new Error('HubSpot is not set up');
    }
    return hubspot;
  }

  async function findLabel(property: string, { connectionId, step }: Contact) {
    const mapped = step.mapping.find((row) => row.property === property);
    if (mapped !== undefined) {
      return mapped.label;
    }
    try {
      return (await readLabels(connectionId)).get(property) ?? property;
    } catch {
      return property;
    }
  }

  async function describeRefusal(
    { platformCode, property }: HubspotContactResult,
    contact: Contact,
  ): Promise<Delivery> {
    if (property === undefined) {
      return refused('refused');
    }
    const isMissing = /REQUIRED|MISSING/.test(platformCode ?? '');
    return refused(isMissing ? 'missing_property' : 'invalid_value', {
      property,
      label: await findLabel(property, contact),
    });
  }

  return async (
    { lead, sendId, workspaceId }: ClaimedStep,
    step: HubspotStep,
  ): Promise<Delivery> => {
    const { email, ...properties } = fillMapping(step.mapping, lead.facts);
    if (email === undefined) {
      return refused('missing_email');
    }
    const { connectionId } = await findDestination(database, {
      workspaceId,
      platform: 'hubspot',
      platformsSetUp: access.platformsSetUp,
    });
    if (connectionId === null) {
      return refused('not_connected');
    }
    const contacts = [{ traceId: sendId, email, properties }];
    try {
      const [result] = await access.withAccessToken(connectionId, ({ accessToken }) =>
        requireHubspot().upsertContacts({ accessToken, contacts }),
      );
      return result?.outcome === 'refused'
        ? await describeRefusal(result, { connectionId, step })
        : delivered();
    } catch (error) {
      return readPlatformError(error, { isRepeatable: true });
    }
  };
}
