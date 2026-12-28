import { sitesSchema } from '@swift-wing/shared';
import type { SignalKind } from '@swift-wing/shared';
import type { LoaderFunctionArgs } from 'react-router';
import { loadFromApi } from '../call-api.server.ts';
import type { FormSites } from './use-signal-form.ts';

export async function loadFormSites(
  args: LoaderFunctionArgs,
  kind: SignalKind,
): Promise<FormSites> {
  if (kind !== 'form_sent') {
    return { isAdmin: false, sites: [] };
  }
  const { isAdmin, sites } = await loadFromApi(args, { path: '/sites', schema: sitesSchema });
  return { isAdmin, sites: sites.map(({ id, readsForms }) => ({ id, readsForms })) };
}
