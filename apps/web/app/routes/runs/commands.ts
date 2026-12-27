import { data } from 'react-router';
import { submitToApi, writeJson } from '../../call-api.server.ts';
import { runAnswerSchema, runCommandSchema } from '../../runs/run-commands.ts';
import { unreachable } from '../../send-command.ts';
import type { Route } from './+types/commands';

export async function action(args: Route.ActionArgs) {
  const command = runCommandSchema.safeParse(await args.request.json());
  if (!command.success) {
    throw data({ error: 'The request is not valid.' }, { status: 400 });
  }
  const { intent, ...body } = command.data;
  return Response.json(
    await submitToApi(args, {
      failure: unreachable,
      path: `/runs/${encodeURIComponent(args.params.runId)}/${intent}`,
      schema: runAnswerSchema,
      init: writeJson(body),
    }),
  );
}
