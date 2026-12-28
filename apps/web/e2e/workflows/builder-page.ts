import { workflowDefinitionSchema, findStep } from '@swift-wing/shared';
import type { WorkflowDefinition } from '@swift-wing/shared';
import type { Locator, Page } from '@playwright/test';
import { z } from 'zod';
import { changeAnswers, readRequests } from '../leads/example-api.ts';
import { expect } from '../leads/open-leads.ts';
import { makeWorkflow, workflowAddress } from './example-workflows.ts';

const savedSchema = z.object({ baseVersion: z.number(), definition: workflowDefinitionSchema });

export const findStepButton = (page: Page, stepId: string) =>
  page.locator(`button[data-step="${stepId}"]`).filter({ visible: true });

export const findPanel = (page: Page, name: string | RegExp) =>
  page.getByRole('complementary', { name });

export const findButton = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true });

export async function choose(page: Page, field: Locator, option: string) {
  await field.click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

export async function saveAndRead(page: Page) {
  const place = `PUT ${workflowAddress}`;
  const before = await readRequests(place);
  await changeAnswers({ [place]: { body: { version: 4, onTheirWay: 0 } } });
  await findButton(page, 'Save workflow').click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  const requests = await readRequests(place);
  expect(requests).toHaveLength(before.length + 1);
  return savedSchema.parse(requests.at(-1)?.body);
}

export async function keepSaved(definition: WorkflowDefinition, version = 4) {
  await changeAnswers({
    [`GET ${workflowAddress}`]: { body: makeWorkflow({ definition, version }) },
  });
}

export function readBranch(definition: WorkflowDefinition, forkId: string) {
  const fork = findStep(definition, forkId);
  if (fork?.type !== 'if_else') {
    throw new Error('This step is not an If / else.');
  }
  return {
    yes: fork.yes.map(({ type }) => type),
    no: fork.no.map(({ type }) => type),
  };
}
