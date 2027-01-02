import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { LeftOutPart } from './left-out-part.tsx';

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(cleanup);

const moments = { now: new Date('2027-01-02T12:00:00Z'), timeZone: 'UTC' };
const leftOut = [
  {
    platform: 'meta' as const,
    countedAt: '2027-01-02T08:30:00.000Z',
    groups: [{ country: 'US', reason: 'no_details' as const, count: 242 }],
  },
];

function show(isDeleted: boolean, closingCountries: string[] = []) {
  render(
    <SwiftwingProvider>
      <LeftOutPart audience={{ closingCountries, isDeleted, leftOut }} moments={moments} />
    </SwiftwingProvider>,
  );
}

test('the page of an audience shows the groups of its last sync', () => {
  show(false);
  expect(screen.getByRole('heading', { name: '242 leads are left out' })).toBeDefined();
  expect(screen.getByText('Last sync: Today, 08:30')).toBeDefined();
});

test.each([[[]], [['EG']]])(
  'a deleted audience shows no groups and no closed line, %j',
  (closingCountries) => {
    show(true, closingCountries);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  },
);
