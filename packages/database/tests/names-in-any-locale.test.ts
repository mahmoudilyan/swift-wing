import { expect, test } from 'vitest';
import { findBuilderFacts, indexWorkspaceChanges } from '../src/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase("template template0 encoding 'UTF8' locale 'C'");

test('sorts names like people do in a database that compares bytes', async () => {
  const workspaceId = await createWorkspace(database);
  for (const name of ['Zürich', 'Älteste', 'agencies', 'Brokers']) {
    await createLeadList(database, {
      workspaceId,
      name,
      fields: ['name', 'industry'],
      leads: [{ name: `Lead of ${name}`, industry: name === 'Brokers' ? 'Banking' : 'banking' }],
    });
  }
  await indexWorkspaceChanges(database, { workspaceId });

  const { industries, lists } = await findBuilderFacts(database, workspaceId);

  expect(lists.map(({ name }) => name)).toEqual(['agencies', 'Älteste', 'Brokers', 'Zürich']);
  expect(industries).toEqual(['banking']);
});
