import { adCountryRules } from '@swift-wing/shared';
import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, render, screen, within } from '@testing-library/react';
import { createRoutesStub } from 'react-router';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { describeRule } from '../../ads/describe-rules.ts';
import AudienceRules from './rules.tsx';

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(cleanup);

function openRules() {
  const Page = () => (
    <SwiftwingProvider>
      <AudienceRules />
    </SwiftwingProvider>
  );
  const Stub = createRoutesStub([{ path: '/ads/rules', Component: Page }]);
  render(<Stub initialEntries={['/ads/rules']} />);
}

test('shows every row of the table with its level, reason, certainty, sources and day', () => {
  openRules();
  const headings = screen.getAllByRole('heading', { level: 2 });
  expect(headings.map(({ textContent }) => textContent)).toEqual(
    adCountryRules.map(({ name }) => name),
  );
  for (const rule of adCountryRules) {
    const row = within(screen.getByRole('region', { name: rule.name }));
    const { certainty, checkedOn, who } = describeRule(rule);
    for (const words of [who, rule.why, certainty, checkedOn]) {
      expect(row.getAllByText(words).length).toBeGreaterThan(0);
    }
    const links = row.queryAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      rule.sources.map(({ url }) => url),
    );
    expect(links.map(({ textContent }) => textContent)).toEqual(
      rule.sources.map(({ label }) => label),
    );
    expect(row.queryByText('We have not read the law') === null).toBe(rule.sources.length > 0);
  }
});

test('says that it is no legal advice, and what counts for a country that is not named', () => {
  openRules();
  expect(screen.getByText('This is not legal advice.')).toBeDefined();
  expect(
    screen.getByText(/A country that is not named here follows the rule for every other country\./),
  ).toBeDefined();
  for (const sentence of [
    'Contact details that Swiftwing found are not sent in any country.',
    'A phone number or a website from another country can make the rule stricter, never looser.',
    'The same is true for a country that Swiftwing found.',
  ]) {
    expect(screen.getByText((words) => words.includes(sentence))).toBeDefined();
  }
  const american = within(screen.getByRole('region', { name: 'United States' }));
  expect(american.getByText(/but only with details you have yourself$/)).toBeDefined();
  expect(screen.getByRole('link', { name: 'Ad audiences' }).getAttribute('href')).toBe('/ads');
});
