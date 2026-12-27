import { z } from 'zod';
import type { AdAccount } from '../ad-platform.ts';
import { buildUrl } from '../build-url.ts';
import type { Send } from '../http.ts';
import { PlatformError } from '../platform-error.ts';
import type { GoogleAdsSettings } from '../platform-settings.ts';
import { splitIntoBatches } from '../sending-limits.ts';
import { notAdsUserCode } from './errors.ts';

const apiPath = '/v26';
const atOnce = 5;
const kindsToLeaveOut = new Set(['no_permission', 'account_closed', 'not_found']);

const query =
  'SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.manager, customer_client.test_account, customer_client.status FROM customer_client WHERE customer_client.level <= 1';

const accessibleSchema = z.object({ resourceNames: z.array(z.string()).default([]) });

const customerSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  descriptiveName: z.string().optional(),
  currencyCode: z.string().default(''),
  manager: z.boolean().default(false),
  testAccount: z.boolean().default(false),
  status: z.string().optional(),
});

const searchSchema = z.object({
  results: z.array(z.object({ customerClient: customerSchema })).default([]),
  nextPageToken: z.string().optional(),
});

type Customer = z.output<typeof customerSchema>;

function readUnusable(customer: Customer): AdAccount['unusable'] {
  if (customer.manager) return 'manager';
  if (customer.testAccount) return 'test';
  return customer.status === 'ENABLED' ? undefined : 'closed';
}

function toAccount(customer: Customer, rootId: string): AdAccount {
  return {
    id: customer.id,
    name: customer.descriptiveName ?? customer.id,
    currency: customer.currencyCode,
    loginAccountId: customer.id === rootId ? undefined : rootId,
    unusable: readUnusable(customer),
  };
}

export async function listGoogleAccounts({
  settings,
  send,
  accessToken,
}: {
  settings: GoogleAdsSettings;
  send: Send;
  accessToken: string;
}): Promise<readonly AdAccount[]> {
  const operation = 'listAccounts';

  async function readCustomers(rootId: string) {
    const accounts: AdAccount[] = [];
    let pageToken: string | undefined;
    do {
      const { data } = await send({
        operation,
        method: 'POST',
        url: buildUrl(settings.adsApiUrl, `${apiPath}/customers/${rootId}/googleAds:search`),
        accessToken,
        headers: { 'login-customer-id': rootId },
        json: { query, ...(pageToken === undefined ? {} : { pageToken }) },
        schema: searchSchema,
      });
      accounts.push(...data.results.map(({ customerClient }) => toAccount(customerClient, rootId)));
      pageToken = data.nextPageToken;
    } while (pageToken);
    return accounts;
  }

  async function readCustomersIfAllowed(rootId: string) {
    try {
      return await readCustomers(rootId);
    } catch (error) {
      const isClosedToUs = error instanceof PlatformError && kindsToLeaveOut.has(error.kind);
      if (!isClosedToUs) throw error;
      return error;
    }
  }

  async function readRootIds() {
    try {
      const { data } = await send({
        operation,
        url: buildUrl(settings.adsApiUrl, `${apiPath}/customers:listAccessibleCustomers`),
        accessToken,
        schema: accessibleSchema,
      });
      return data.resourceNames.map((name) => name.slice(name.lastIndexOf('/') + 1));
    } catch (error) {
      const hasNoAds = error instanceof PlatformError && error.platformCode === notAdsUserCode;
      if (!hasNoAds) throw error;
      return [];
    }
  }

  const answers: Awaited<ReturnType<typeof readCustomersIfAllowed>>[] = [];
  for (const batch of splitIntoBatches(await readRootIds(), atOnce)) {
    answers.push(...(await Promise.all(batch.map(readCustomersIfAllowed))));
  }
  const refusal = answers.find((answer) => answer instanceof PlatformError);
  if (refusal && answers.every((answer) => answer instanceof PlatformError)) throw refusal;

  const accounts = new Map<string, AdAccount>();
  for (const account of answers.flatMap((answer) =>
    answer instanceof PlatformError ? [] : answer,
  )) {
    if (!accounts.has(account.id) || account.loginAccountId === undefined) {
      accounts.set(account.id, account);
    }
  }
  return [...accounts.values()];
}
