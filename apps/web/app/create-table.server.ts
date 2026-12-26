import { createdSheetSchema, importPreviewSchema } from '@swift-wing/shared';
import { redirect } from 'react-router';
import type { ActionFunctionArgs } from 'react-router';
import { forwardBody, submitToApi } from './call-api.server.ts';

export function previewFile(args: ActionFunctionArgs) {
  return submitToApi(args, {
    path: '/sheets/imports/preview',
    schema: importPreviewSchema,
    init: forwardBody(args.request),
  });
}

export async function importFile(args: ActionFunctionArgs) {
  const { error, value } = await submitToApi(args, {
    path: '/sheets/imports',
    schema: createdSheetSchema,
    init: forwardBody(args.request),
  });
  if (error !== undefined) {
    return { error };
  }
  return redirect(`/tables/${value.id}/import`);
}

export async function createEmptyTable(args: ActionFunctionArgs) {
  const form = await args.request.formData();
  const { error, value } = await submitToApi(args, {
    path: '/sheets',
    schema: createdSheetSchema,
    init: {
      body: JSON.stringify({ name: form.get('name') }),
      headers: { 'content-type': 'application/json' },
    },
  });
  if (error !== undefined) {
    return { error };
  }
  return redirect(`/tables/${value.id}`);
}
