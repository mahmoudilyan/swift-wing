import { settingsSchema } from '@swift-wing/shared';
import { Button, Notice, PhoneAction } from '@swift-wing/ui';
import { Outlet, useNavigation } from 'react-router';
import { loadFromApi, submitToApi, writeJson } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { readSettingsForm } from '../../settings/read-settings-form.ts';
import { SettingsForm } from '../../settings/settings-form.tsx';
import { SettingsPage } from '../../settings/settings-page.tsx';
import type { Route } from './+types/workspace';

const formId = 'settings-form';
const saveFailure = 'We could not save your changes. Check your connection and try again.';

export function meta() {
  return [{ title: 'Settings | Swiftwing' }];
}

export function loader(args: Route.LoaderArgs) {
  return loadFromApi(args, { path: '/workspace/settings', schema: settingsSchema });
}

export async function action(args: Route.ActionArgs) {
  const { change, errors } = readSettingsForm(await args.request.formData());
  if (errors !== undefined) {
    return { errors };
  }
  const { error } = await submitToApi(args, {
    failure: saveFailure,
    method: 'PATCH',
    path: '/workspace/settings',
    schema: settingsSchema,
    init: writeJson(change),
  });
  return error === undefined ? { isSaved: true } : { error };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(saveFailure, () => serverAction());
}

type Answer = {
  error?: string | undefined;
  errors?: ReturnType<typeof readSettingsForm>['errors'];
  isSaved?: boolean | undefined;
};

function SaveButton({ isSaving, isWide }: { isSaving: boolean; isWide?: boolean }) {
  return (
    <Button type="submit" form={formId} variant="primary" isBusy={isSaving} isWide={isWide}>
      {isSaving ? 'Saving' : 'Save changes'}
    </Button>
  );
}

export default function WorkspaceSettings({ actionData, loaderData }: Route.ComponentProps) {
  const isSaving = useNavigation().formMethod === 'POST';
  const { error, errors, isSaved = false }: Answer = isSaving ? {} : (actionData ?? {});
  return (
    <>
      <SettingsPage
        address="/settings"
        actions={<SaveButton isSaving={isSaving} />}
        message={isSaved && <Notice tone="plain" title="Saved" />}
        problem={error !== undefined && <Notice isAnnounced title={error} />}
      >
        <SettingsForm id={formId} settings={loaderData} serverErrors={errors} />
        <PhoneAction>
          <SaveButton isSaving={isSaving} isWide />
        </PhoneAction>
      </SettingsPage>
      <Outlet />
    </>
  );
}
