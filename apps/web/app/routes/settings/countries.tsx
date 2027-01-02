import { settingsSchema } from '@swift-wing/shared';
import { redirect, useNavigate, useNavigation } from 'react-router';
import { loadFromApi, submitToApi, writeJson } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { CompanyCountriesDialog } from '../../settings/company-countries-dialog.tsx';
import { readCountriesForm } from '../../settings/read-countries-form.ts';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import type { Route } from './+types/countries';

export const handle: PageHandle = { isOverlay: true };

const saveFailure = 'We could not save the countries. Check your connection and try again.';

export function meta() {
  return [{ title: 'Where your company works | Swiftwing' }];
}

export function loader(args: Route.LoaderArgs) {
  return loadFromApi(args, { path: '/workspace/settings', schema: settingsSchema });
}

export async function action(args: Route.ActionArgs) {
  const read = readCountriesForm(await args.request.formData());
  if (read.error !== undefined) {
    return { error: read.error };
  }
  const { error } = await submitToApi(args, {
    failure: saveFailure,
    method: 'PATCH',
    path: '/workspace/settings',
    schema: settingsSchema,
    init: writeJson(read.change),
  });
  return error === undefined ? redirect('/settings') : { error };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(saveFailure, () => serverAction());
}

export default function CompanyCountries({ actionData, loaderData }: Route.ComponentProps) {
  const navigate = useNavigate();
  return (
    <CompanyCountriesDialog
      error={actionData?.error}
      isSaving={useNavigation().state !== 'idle'}
      settings={loaderData}
      onClose={() => void navigate('/settings', { preventScrollReset: true })}
    />
  );
}
