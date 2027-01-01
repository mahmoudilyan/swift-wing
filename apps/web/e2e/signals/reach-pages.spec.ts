import type { Page } from '@playwright/test';
import { usedIntegrations } from '../../tests/integration-example.ts';
import { siteId } from '../../tests/signal-example.ts';
import type { Answers } from '../leads/example-api.ts';
import { expect, phone, test, wide } from '../leads/open-leads.ts';
import { answerSignals, hitId, now, signalId } from './example-signals.ts';

const { accounts, ...integrations } = usedIntegrations;
const answers: Answers = {
  ...answerSignals(),
  'GET /connections': { body: { platforms: accounts } },
  'GET /integrations': { body: integrations },
  'GET /workspace/settings': {
    body: {
      name: 'Example workspace',
      isAdmin: true,
      runLimitMicros: 50_000,
      leadLimitMicros: null,
      emails: {
        runFinished: true,
        runPaused: true,
        failure: true,
        lowCredits: true,
        firstVisit: true,
        isSetUp: false,
        address: null,
      },
    },
  },
};

const newPages = [
  '/settings/integrations',
  '/settings/integrations/calendly',
  '/settings/integrations/hubspot',
  '/settings/integrations/slack',
  '/settings/integrations/webhooks',
  '/settings/integrations/zapier',
  '/settings/website-script',
  '/settings/website-script/new',
  '/signals',
  `/signals/${signalId}`,
  `/signals/hits/${hitId}`,
  '/signals/new',
  '/signals/new/form',
  '/signals/new/meeting',
  '/signals/new/page',
  '/signals/new/tool',
];

const opened = new Set(['/more', '/settings', ...newPages]);

async function listLinks(page: Page) {
  const addresses = await page
    .getByRole('link')
    .filter({ visible: true })
    .evaluateAll((links) =>
      links.flatMap((link) =>
        link instanceof HTMLAnchorElement && link.origin === location.origin ? [link.pathname] : [],
      ),
    );
  return addresses.filter((address) => /^\/(?:more|settings|signals)(?:\/|$)/.test(address));
}

for (const [name, size] of [
  ['a wide screen', wide],
  ['a phone', phone],
] as const) {
  test(`every page about signals can be reached by clicking on ${name}`, async ({ open, page }) => {
    test.slow();
    await page.clock.setFixedTime(now);
    await page.setViewportSize(size);
    await open(answers, '/signals');
    if (size === phone) {
      await page.getByRole('button', { name: 'Search and filter' }).click();
    }
    await page.getByText('What you track').click();
    await expect(page).toHaveURL('/signals/tracked');
    const tracked = page.locator(`a[href="/signals/${signalId}"]`);
    await expect(tracked.filter({ visible: true }).first()).toBeVisible();
    const found = new Set(await listLinks(page));
    for (const address of found) {
      if (opened.has(address)) {
        await page.goto(address);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        for (const next of await listLinks(page)) {
          found.add(next);
        }
      }
    }
    expect(newPages.filter((address) => !found.has(address))).toEqual([]);

    await page.goto('/settings/website-script');
    await page.getByRole('button', { name: 'Check now: kestrel.example' }).click();
    await expect(page).toHaveURL(`/settings/website-script/${siteId}`);
  });
}
