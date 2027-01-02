import { permissionLabel } from '@swift-wing/shared';
import type { Estimate } from '@swift-wing/shared';
import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRoutesStub } from 'react-router';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { useMoments } from '../use-moments.ts';
import { startDraft } from './audience-draft.ts';
import { AudienceFormPage } from './audience-form.tsx';
import { readSentAudience } from './read-sent-audience.server.ts';
import { useAudienceForm } from './use-audience-form.ts';

const listId = '0193b4c0-0000-7000-8000-000000000001';
const estimate: Estimate = {
  leadCount: 400,
  withNameAndCompany: 400,
  withEmail: 400,
  withPhone: 0,
  platforms: [],
  findEmails: null,
};

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(cleanup);

function FirstAudience() {
  const form = useAudienceForm({
    answer: undefined,
    context: {
      accounts: [
        {
          platform: 'linkedin',
          state: 'connected',
          connection: null,
          needsSignIn: false,
          meetingsOf: null,
          audienceCount: 0,
          workflowCount: 0,
          stoppedAt: null,
        },
      ],
      companyCountries: null,
      kept: null,
      lists: [{ id: listId, name: 'Freight buyers', leadCount: 400 }],
      names: [],
    },
    start: startDraft(listId),
  });
  return (
    <SwiftwingProvider>
      <AudienceFormPage
        form={form}
        intent="create"
        moments={useMoments(0)}
        returnTo="/ads/new"
        words="Create audience"
        busyWords="Creating audience"
      >
        {null}
      </AudienceFormPage>
    </SwiftwingProvider>
  );
}

function openForm() {
  const sent = vi.fn<(audience: Record<string, unknown>) => void>();
  const Stub = createRoutesStub([
    {
      path: '/ads/new',
      Component: FirstAudience,
      action: async ({ request }) => {
        sent(readSentAudience(await request.formData()));
        return null;
      },
    },
    { path: '/ads/estimate', action: () => ({ value: estimate }) },
  ]);
  render(<Stub initialEntries={['/ads/new']} />);
  const field = screen.getByRole('combobox', { name: 'Where does your company work?' });
  return {
    field,
    sent,
    type: (value: string) => {
      fireEvent.change(field, { target: { value } });
    },
    save: () => {
      const [button] = screen.getAllByRole('button', { name: 'Create audience' });
      if (button !== undefined) {
        fireEvent.click(button);
      }
    },
  };
}

test.each([
  ['after the field was left', true],
  ['while the field still has the focus', false],
])('a country that was only half typed stops the save, %s', async (_, isLeft) => {
  const { field, save, sent, type } = openForm();
  type('united states');
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
  fireEvent.click(screen.getByRole('checkbox', { name: permissionLabel }));
  type('Germ');
  if (isLeft) {
    fireEvent.blur(field);
  }
  save();

  await waitFor(() => {
    expect(document.activeElement).toBe(field);
  });
  expect(screen.getByText('Choose one from the list.')).toBeDefined();
  expect(field.getAttribute('aria-invalid')).toBe('true');
  type('Germa');
  expect(field.getAttribute('aria-invalid')).toBeNull();
  expect(sent).not.toHaveBeenCalled();

  type('');
  save();
  await waitFor(() => {
    expect(sent).toHaveBeenCalledTimes(1);
  });
  expect(sent).toHaveBeenCalledWith(expect.objectContaining({ companyCountries: ['US'] }));
});
