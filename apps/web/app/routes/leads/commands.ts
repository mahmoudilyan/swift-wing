import { data } from 'react-router';
import { submitToApi, writeJson } from '../../call-api.server.ts';
import { describeCommand } from '../../leads/list-command.server.ts';
import { listCommandSchema } from '../../leads/list-commands.ts';
import { unreachable } from '../../send-command.ts';
import type { Route } from './+types/commands';

export async function action(args: Route.ActionArgs) {
  const command = listCommandSchema.safeParse(await args.request.json());
  if (!command.success) {
    throw data({ error: 'The request is not valid.' }, { status: 400 });
  }
  const { body, ...request } = describeCommand(args.params.listId, command.data);
  return Response.json(
    await submitToApi(args, {
      ...request,
      failure: unreachable,
      ...(body === undefined ? {} : { init: writeJson(body) }),
    }),
  );
}
