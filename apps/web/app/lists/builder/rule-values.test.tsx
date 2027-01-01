import type { Rule } from '@swift-wing/shared';
import { SwiftwingProvider } from '@swift-wing/ui';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { RuleValues } from './rule-values.tsx';

const findCompanies = vi.fn<(technologies: readonly string[]) => void>();
const answer = vi.fn<(...request: Parameters<typeof fetch>) => Promise<Response>>();
const tools = [
  { name: 'Clay', companyCount: 6012 },
  { name: 'Claygent', companyCount: 1 },
];

function Field() {
  const [rule, setRule] = useState<Rule>({
    ...{ kind: 'rule', id: 'a', field: 'company_uses', operator: 'any_of' },
    values: [],
  });
  return (
    <RuleValues
      hasToolSearch
      rule={rule}
      choices={{ choices: [], allowsOthers: true }}
      describedBy={undefined}
      isInvalid={false}
      onChange={(values) => {
        setRule({ ...rule, values });
      }}
      onFindCompanies={findCompanies}
      onProblem={() => undefined}
    />
  );
}

function open() {
  render(
    <SwiftwingProvider>
      <Field />
    </SwiftwingProvider>,
  );
  const input = screen.getByRole('combobox', { name: 'Values' });
  return {
    input,
    type: (value: string) => {
      fireEvent.change(input, { target: { value } });
    },
    press: (key: string) => {
      fireEvent.keyDown(input, { key, code: key });
    },
    options: () =>
      screen
        .queryAllByRole('option', { hidden: true })
        .filter((option) => option.ariaDisabled !== 'true')
        .map((option) => option.textContent),
    chips: () =>
      screen
        .queryAllByRole('button', { name: /^Remove/ })
        .map((button) => button.getAttribute('aria-label')),
  };
}

function wait(milliseconds: number) {
  return act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

beforeEach(() => {
  vi.useFakeTimers();
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal('fetch', answer);
  answer.mockImplementation(() =>
    Promise.resolve(Response.json({ value: { status: 'done', tools } })),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  answer.mockReset();
  findCompanies.mockReset();
});

test('suggests tools with their companies, and asks once for quick typing', async () => {
  const { input, options, type } = open();
  fireEvent.click(input);
  expect(screen.getByText('Type the name of a tool, such as Clay')).toBeDefined();
  type('c');
  await wait(100);
  type('Cla');
  expect(screen.getByRole('status').textContent).toBe('Looking for tools');
  await wait(250);

  expect(options()).toEqual(['Clay6,012 companies', 'Claygent1 company']);
  expect(screen.getByRole('status').textContent).toBe('2 tools found');
  expect(answer.mock.calls.map(([url]) => url)).toEqual(['/lists/new/tools?text=cla']);
});

test('adds the tool under its own name, and does not offer it again', async () => {
  const { chips, options, press, type } = open();
  type('clay');
  await wait(250);
  press('Enter');
  expect(chips()).toEqual(['Remove Clay']);

  type('cla');
  await wait(250);
  expect(options()).toEqual(['Claygent1 company']);
});

test('keeps asking while the answer is on its way', async () => {
  answer.mockResolvedValueOnce(Response.json({ value: { status: 'counting' } }));
  const { options, type } = open();
  type('clay');
  await wait(250);

  expect(answer).toHaveBeenCalledTimes(2);
  expect(options()).toHaveLength(2);
});

test.each([
  ['there is no such tool', { value: { status: 'done', tools: [] } }, 'No tool has that name'],
  [
    'the tools cannot be looked up',
    { error: 'We could not look up the tools.' },
    'We could not look up tools. You can still type the full name.',
  ],
])('takes a typed name along when %s', async (_reason, body, words) => {
  answer.mockImplementation(() => Promise.resolve(Response.json(body)));
  const { chips, press, type } = open();
  type('Our own tool');
  await wait(250);
  expect(screen.getAllByText(words)).toHaveLength(2);

  press('ArrowDown');
  press('Enter');
  expect(chips()).toEqual(['Remove Our own tool']);
});

test('offers the stores on a platform that no tool is named after', async () => {
  answer.mockImplementation(() =>
    Promise.resolve(Response.json({ value: { status: 'done', tools: [] } })),
  );
  const { chips, input, options, press, type } = open();
  type('storeep');
  await wait(250);
  expect(options()).toEqual(['Stores on StoreepIn Companies']);
  expect(screen.getByRole('status').textContent).toBe('Stores on Storeep: under Companies');

  press('ArrowDown');
  press('Enter');
  expect(findCompanies.mock.calls).toEqual([[['storeep']]]);
  expect(chips()).toEqual([]);
  expect(input).toHaveProperty('value', '');
});

test('names the tools first, and then the stores', async () => {
  answer.mockImplementation(() =>
    Promise.resolve(
      Response.json({
        value: { status: 'done', tools: [{ name: 'Shopify', companyCount: 90_000 }] },
      }),
    ),
  );
  const { chips, options, press, type } = open();
  type('shopify');
  await wait(250);
  expect(options()).toEqual(['Shopify90,000 companies', 'Stores on ShopifyIn Companies']);
  expect(screen.getByRole('status').textContent).toBe(
    '1 tool found. Stores on Shopify: under Companies',
  );

  press('Enter');
  expect(chips()).toEqual(['Remove Shopify']);
  expect(findCompanies).not.toHaveBeenCalled();
});
