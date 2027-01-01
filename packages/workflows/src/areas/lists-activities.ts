import {
  emptyDeletedValues,
  forgetLeftOutRows,
  hasLeadChanges,
  listRunningBuilds,
  purgeCompanySearches,
  purgeLists,
  purgePeople,
  purgePeopleSearches,
  purgeToolSearches,
  stopListBuild,
} from '@swift-wing/database';
import { runListBuild, signalLeadIndex } from '../client/list-signals.ts';
import { createCompanySearchActivities } from '../companies/company-search-activities.ts';
import { createLeadIndexActivities } from '../lead-index-activities.ts';
import { createListBuildActivities } from '../list-build-activities.ts';
import { createPeopleSearchActivities } from '../people-search-activities.ts';
import { createToolSearchActivities } from '../tools/tool-search-activities.ts';
import type { Activities, AreaActivities, AreaContext, Job } from './area-activities.ts';

const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;

function createSearchActivities({ dataSource, ...context }: AreaContext): Activities {
  if (dataSource.mode === 'off') {
    return {};
  }
  const search = { ...context, treg: dataSource.treg };
  return {
    ...createPeopleSearchActivities(search),
    ...createCompanySearchActivities(search),
    ...createListBuildActivities(search),
    ...createToolSearchActivities(search),
  };
}

function createMaintenance({
  database,
  dataSource,
  now,
  signalWithStart,
}: AreaContext): Record<string, Job> {
  return {
    async continueLeadIndex() {
      if (await hasLeadChanges(database)) {
        await signalLeadIndex(signalWithStart);
      }
    },
    async continueListBuilds() {
      const isOff = dataSource.mode === 'off';
      const tooOld = now().getTime() - 2 * dayMs;
      for (const { id, createdAt, isListDeleted } of await listRunningBuilds(database)) {
        if (isListDeleted || (isOff && createdAt.getTime() < tooOld)) {
          await stopListBuild(database, id);
        } else if (!isOff) {
          await runListBuild(signalWithStart, id);
        }
      }
    },
  };
}

function createPurge({ database, now }: AreaContext): Record<string, Job> {
  const daysAgo = (days: number) => ({ before: new Date(now().getTime() - days * dayMs) });
  return {
    async purgePeopleSearches() {
      await purgePeopleSearches(database, daysAgo(1));
    },
    async purgeCompanySearches() {
      await purgeCompanySearches(database, daysAgo(7));
    },
    async purgeToolSearches() {
      await purgeToolSearches(database, daysAgo(8));
    },
    async purgeLeftOutRows() {
      await forgetLeftOutRows(database, daysAgo(30));
    },
    async purgeLists() {
      await purgeLists(database, daysAgo(30));
      await emptyDeletedValues(database, daysAgo(30));
      await purgePeople(database);
    },
  };
}

export function createListsActivities(context: AreaContext): AreaActivities {
  return {
    activities: {
      lists: createLeadIndexActivities(context),
      'people-search': createSearchActivities(context),
    },
    maintenance: createMaintenance(context),
    purge: createPurge(context),
  };
}
