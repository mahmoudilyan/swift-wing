import {
  createdSchema,
  importCheckSchema,
  importResultSchema,
  listHeadSchema,
} from '@swift-wing/shared';
import { redirect } from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { forwardBody, loadFromApi, submitToApi } from '../../call-api.server.ts';
import { checkFailure, importFailure } from './import-failures.ts';

export function checkFile(args: ActionFunctionArgs, listId: string | undefined) {
  const search = listId === undefined ? '' : `?${new URLSearchParams({ listId }).toString()}`;
  return submitToApi(args, {
    failure: checkFailure,
    path: `/imports/check${search}`,
    schema: importCheckSchema,
    init: forwardBody(args.request),
  });
}

export async function importFile(args: ActionFunctionArgs, address: string) {
  const { error, value } = await submitToApi(args, {
    failure: importFailure,
    path: '/imports',
    schema: createdSchema,
    init: forwardBody(args.request),
  });
  return error === undefined ? redirect(`${address}/${value.id}`) : { error };
}

export async function loadImportList(args: LoaderFunctionArgs, listId: string) {
  const { columns, id, isLive, name } = await loadFromApi(args, {
    path: `/lists/${encodeURIComponent(listId)}`,
    schema: listHeadSchema,
  });
  if (isLive) {
    throw redirect(`/lists/${id}`);
  }
  return {
    id,
    name,
    columns: columns.map((column) => ({ id: column.id, name: column.name, field: column.field })),
  };
}

export function loadImportResult(args: LoaderFunctionArgs, importId: string) {
  return loadFromApi(args, {
    path: `/imports/${encodeURIComponent(importId)}`,
    schema: importResultSchema,
  });
}
