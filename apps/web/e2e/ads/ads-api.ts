import { request } from '@playwright/test';
import type { APIResponse } from '@playwright/test';

const { E2E_ADS_API_PORT = '4358' } = process.env;
const baseURL = `http://127.0.0.1:${E2E_ADS_API_PORT}`;

export type PlatformName = 'calendly' | 'google_ads' | 'hubspot' | 'linkedin' | 'meta' | 'slack';

export type Scenario = {
  accounts?: PlatformName[];
  changes?: string[];
  companyCountries?: string[];
  hasAudiences?: boolean;
  hasLists?: boolean;
};

type OfferedAccount = {
  id: string;
  name: string;
  currency: string;
  state: 'open' | 'view_only' | 'terms_not_accepted';
};

export type SignIn = {
  platform: PlatformName;
  outcome?: 'approved' | 'cancelled';
  withheldScopes?: string[];
  linkedinAccounts?: OfferedAccount[];
  metaAccounts?: OfferedAccount[];
};

export type PreparedScenario = {
  audienceIds: Record<string, string>;
  listIds: Record<string, string>;
};

async function send<Answer>(
  path: string,
  body: object,
  read: (response: APIResponse) => Promise<Answer>,
) {
  const api = await request.newContext({ baseURL });
  try {
    const response = await api.post(`/test/${path}`, { data: body });
    if (!response.ok()) {
      throw new Error(`${path} answered ${response.status()}: ${await response.text()}`);
    }
    return await read(response);
  } finally {
    await api.dispose();
  }
}

export function prepareAds(scenario: Scenario) {
  return send<PreparedScenario>('scenario', scenario, (response) => response.json());
}

export function setSignIn(signIn: SignIn) {
  return send('sign-in', signIn, () => Promise.resolve());
}
