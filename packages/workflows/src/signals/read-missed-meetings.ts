import { PlatformError } from '@swift-wing/connections';
import type { CalendlyReads } from '@swift-wing/connections';
import { listMissedSubscriptions, saveSubscription, storeMeetings } from '@swift-wing/database';
import type { CalendlySubscription } from '@swift-wing/database';
import type { Job } from '../areas/area-activities.ts';
import { forEachOf } from '../audiences/audience-maintenance.ts';
import type { AudienceTools } from '../audiences/audience-tools.ts';
import { openCalendly } from './calendly-tools.ts';
import type { CalendlyTools } from './calendly-tools.ts';

type Missed = CalendlySubscription & { missedSince: Date };

const accountsAtOnce = 20;
const nothingMissed = { missedSince: null, missedPage: null };

async function readPage(tools: CalendlyTools, missed: Missed, reads: CalendlyReads) {
  const { access, calendly, database } = tools;
  const { connectionId, id: subscriptionId, missedPage: page, missedSince: since } = missed;
  const { meetings, nextPage } = await access.withAccessToken(connectionId, ({ accessToken }) =>
    calendly.listMeetings({ accessToken, reads, since, page }),
  );
  await storeMeetings(database, { subscriptionId, meetings, at: access.now() });
  await saveSubscription(
    database,
    subscriptionId,
    nextPage === null ? nothingMissed : { missedPage: nextPage },
  );
}

async function readMissed(tools: CalendlyTools, missed: Missed) {
  if (missed.reads === null) {
    return;
  }
  try {
    await readPage(tools, missed, missed.reads);
  } catch (error) {
    if (!(error instanceof PlatformError)) {
      throw error;
    }
    tools.log('warn', 'The meetings that were missed could not be read', {
      connectionId: missed.connectionId,
      reason: error.message,
    });
    if (error.kind === 'refused') {
      const again = missed.missedPage === null ? nothingMissed : { missedPage: null };
      await saveSubscription(tools.database, missed.id, again);
    }
  }
}

export function createReadMissedMeetings(audienceTools: AudienceTools): Job {
  const tools = openCalendly(audienceTools);
  return async () => {
    if (tools === undefined) {
      return;
    }
    const missed = await listMissedSubscriptions(tools.database, { limit: accountsAtOnce });
    await forEachOf(missed, (subscription) => readMissed(tools, subscription));
  };
}
