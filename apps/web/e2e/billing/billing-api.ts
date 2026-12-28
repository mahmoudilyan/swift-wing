import { request } from '@playwright/test';
import type { APIResponse } from '@playwright/test';

const { E2E_BILLING_API_PORT = '4328' } = process.env;
const baseURL = `http://127.0.0.1:${E2E_BILLING_API_PORT}`;

type Scenario = {
  name: 'free' | 'growth' | 'out-of-credits' | 'payment-failed';
  card?: 'declined' | 'ok' | 'requires_action';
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

const ignore = () => Promise.resolve();

export function prepareScenario(scenario: Scenario) {
  return send('scenario', scenario, ignore);
}

export function setStripe(isDown: boolean) {
  return send('stripe', { isDown }, ignore);
}

export function settleCheckout(id: string) {
  return send('settled-checkout', { id }, ignore);
}

export function completeCheckout(address: string, isSlow = false) {
  return send<{ address: string; id: string }>('checkout', { address, isSlow }, (response) =>
    response.json(),
  );
}

export function deliverEvents() {
  return send<{ statuses: number[] }>('events', {}, (response) => response.json());
}
