import type { SignalKind, SignalOptions, TrackedSignal } from '@swift-wing/shared';
import { fireEvent, screen } from '@testing-library/react';
import ChooseSignal from '../app/routes/signals/choose.tsx';
import EditSignalPage from '../app/routes/signals/edit.tsx';
import NewSignalPage from '../app/routes/signals/new.tsx';
import { findKind } from '../app/signals/describe-signals.ts';
import type { FormSites } from '../app/signals/use-signal-form.ts';
import { showPage } from './show-page.tsx';
import { createOptions, createTracked, exampleNow, siteId, writeId } from './signal-example.ts';

const readyForms: FormSites = { isAdmin: true, sites: [{ id: siteId, readsForms: true }] };
export const oneList = createOptions().lists.slice(0, 1);

type Shown = {
  options?: SignalOptions;
  formSites?: FormSites;
  signal?: TrackedSignal;
  kind?: SignalKind;
};

export async function showSignalForm(
  address: string,
  { formSites = readyForms, kind, options = createOptions(), signal = createTracked() }: Shown = {},
) {
  const loadedAt = exampleNow;
  showPage(
    [
      {
        path: 'signals/new',
        Component: ChooseSignal,
        loader: () => ({ kinds: options.kinds, loadedAt, sites: options.sites }),
      },
      {
        path: 'signals/new/:kind',
        Component: NewSignalPage,
        loader: ({ params }) => ({
          formSites,
          kind: kind ?? findKind(params['kind']),
          loadedAt,
          options,
          requestId: writeId(900),
        }),
      },
      {
        path: 'signals/:signalId',
        Component: EditSignalPage,
        loader: () => ({ formSites, loadedAt, options, signal }),
      },
      { path: 'signals/tracked', Component: () => <h1>What you track</h1> },
      { path: 'lists/new', Component: () => <h1>New list</h1> },
    ],
    address,
  );
  await screen.findByRole('heading', { level: 1 });
}

export const press = (name: string) => {
  const [button] = screen.getAllByRole('button', { name });
  if (button === undefined) {
    throw new Error(`There is no button ${name}.`);
  }
  fireEvent.click(button);
};
export const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
