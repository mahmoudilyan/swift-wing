import type { Billing, Settings } from '@swift-wing/shared';
import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createRoutesStub } from 'react-router';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { BillingMessage, BillingProblem } from './billing-messages.tsx';
import { billingExample } from '../../tests/billing-example.ts';
import { CreditsPart } from './credits-part.tsx';
import { InvoicesPart } from './invoices-part.tsx';
import { PlanPart } from './plan-part.tsx';
import { SettingsForm } from './settings-form.tsx';

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(cleanup);

function show(children: ReactNode, action = vi.fn(() => null)) {
  const Stub = createRoutesStub([
    {
      path: '/settings',
      Component: () => <SwiftwingProvider>{children}</SwiftwingProvider>,
      action,
    },
  ]);
  render(<Stub initialEntries={['/settings']} />);
  return action;
}

function showBilling(change: Partial<Billing>) {
  const billing = { ...billingExample, ...change };
  show(
    <>
      <BillingMessage billing={billing} done={null} />
      <BillingProblem billing={billing} error={undefined} />
      <CreditsPart billing={billing} />
      <PlanPart billing={billing} />
      <InvoicesPart billing={billing} />
    </>,
  );
}

function listButtons() {
  return [...screen.queryAllByRole('button'), ...screen.queryAllByRole('link')].map(
    ({ textContent }) => textContent,
  );
}

test('an admin can change the plan, the card and cancel, and open every invoice', () => {
  showBilling({});

  const plans = within(screen.getByRole('region', { name: 'Plans' }));
  expect(plans.getAllByRole('row').map(({ textContent }) => textContent)).toEqual([
    'PlanCredits a monthPrice a month1,000 more creditsAction',
    'Small2,500$49$24Change to Small',
    'Middle10,000$149$18.50Your plan',
    'Large40,000$399$12Change to Large',
  ]);
  expect(plans.getAllByRole('rowheader')).toHaveLength(3);
  expect(screen.getByRole('button', { name: 'Cancel plan' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Change card' })).toBeDefined();
  const [download] = screen.getAllByRole('link', { name: 'Download the invoice of 1 Dec 2026' });
  expect(download?.getAttribute('href')).toBe(
    '/settings/plan/invoices/0193b4c0-0000-7000-8000-000000000001',
  );
});

test('a member sees credits and prices, and nothing to press', () => {
  showBilling({ isAdmin: false, canBuyCredits: false, invoices: [], paymentMethod: null });

  expect(screen.getByText('4,347 left')).toBeDefined();
  expect(screen.getByRole('region', { name: 'Plans' })).toBeDefined();
  expect(
    screen.getByText('Only an admin of this workspace can change the plan or buy credits.'),
  ).toBeDefined();
  expect(listButtons()).toEqual([]);
  expect(screen.queryByRole('heading', { name: 'Invoices' })).toBeNull();
});

test('a member is told about a failed payment without a button', () => {
  showBilling({ isAdmin: false, canBuyCredits: false, status: 'payment_due' });

  expect(screen.getByText('Your last payment did not go through')).toBeDefined();
  expect(listButtons()).toEqual([]);
});

test('without Stripe settings only the credits show', () => {
  showBilling({ setup: 'not_set_up', canBuyCredits: false, plans: [], current: null });

  expect(screen.getAllByRole('heading').map(({ textContent }) => textContent)).toEqual([
    'Credits in December',
  ]);
  expect(screen.getByText(/^Plans and payments are not set up on this server/)).toBeDefined();
  expect(listButtons()).toEqual([]);
});

test('when Stripe cannot be reached, credits and invoices still show', () => {
  showBilling({ setup: 'unreachable', canBuyCredits: false, plans: [] });

  expect(screen.getByText('4,347 left')).toBeDefined();
  expect(screen.getByText(/^We could not reach our payment provider/)).toBeDefined();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeDefined();
  expect(screen.getAllByRole('link', { name: /^Download/ })).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Change card' })).toBeNull();
});

test('a workspace without a limit has no plan to choose', () => {
  const credits = { ...billingExample.credits, total: null, left: null, free: null, next: null };
  showBilling({ credits, canBuyCredits: false, plans: [], current: null, invoices: [] });

  expect(screen.getByText('5,653 used')).toBeDefined();
  expect(screen.queryByRole('heading', { name: 'Plan' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Invoices' })).toBeNull();
});

test('more than 12 invoices can all be shown', () => {
  showBilling({ hasMoreInvoices: true });

  expect(screen.getByRole('link', { name: 'Show all' }).getAttribute('href')).toBe(
    '/settings/plan?invoices=all',
  );
});

const settings: Settings = {
  name: 'Kestrel Robotics',
  isAdmin: true,
  runLimitMicros: 500_000,
  leadLimitMicros: 25_000,
  emails: {
    isSetUp: true,
    address: 'ada@example.com',
    runFinished: false,
    runPaused: true,
    failure: true,
    lowCredits: true,
    firstVisit: true,
  },
};

function showSettings(change: Partial<Settings>) {
  return show(
    <>
      <SettingsForm id="form" settings={{ ...settings, ...change }} serverErrors={undefined} />
      <button type="submit" form="form">
        Save
      </button>
    </>,
  );
}

test('a wrong name and limit are explained, and the first one gets the focus', async () => {
  const action = showSettings({});
  const name = screen.getByRole('textbox', { name: 'Workspace name' });
  const limit = screen.getByRole('textbox', { name: 'Credits for one run' });
  fireEvent.change(name, { target: { value: ' ' } });
  fireEvent.change(limit, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(document.activeElement).toBe(name);
  });
  expect(screen.getByText('Enter a name.')).toBeDefined();
  const message = document.getElementById(limit.getAttribute('aria-describedby') ?? '');
  expect(message?.textContent).toBe('Enter a whole number from 1 to 1,000,000.');
  expect(action).not.toHaveBeenCalled();
});

test('a member can change only the emails', () => {
  showSettings({ isAdmin: false });

  const isOff = (field: HTMLElement) => field.matches(':disabled');
  expect(screen.getAllByRole('textbox').map(isOff)).toEqual([true, true, true]);
  expect(screen.getAllByRole('checkbox').map(isOff)).toEqual([false, false, false, false, false]);
  expect(screen.getAllByText('Only an admin of this workspace can change this.')).toHaveLength(2);
  expect(screen.queryByRole('link', { name: 'Delete workspace' })).toBeNull();
});

test('emails cannot be chosen on a server that sends none', () => {
  showSettings({ emails: { ...settings.emails, isSetUp: false, address: null } });

  expect(screen.getByText('Emails are not set up on this server.')).toBeDefined();
  expect(screen.getAllByRole('checkbox').every((choice) => choice.matches(':disabled'))).toBe(true);
  expect(screen.getByRole('group', { name: 'Emails to you' })).toBeDefined();
});
