import { data } from 'react-router';
import { submitToApi, writeJson } from '../../call-api.server.ts';
import { unreachable } from '../../send-command.ts';
import { describeSignalCommand } from '../../signals/signal-command.server.ts';
import { signalAnswerSchemas, signalCommandSchema } from '../../signals/signal-commands.ts';
import type { Route } from './+types/commands';

export async function action(args: Route.ActionArgs) {
  const command = signalCommandSchema.safeParse(await args.request.json());
  if (!command.success) {
    throw data({ error: 'The request is not valid.' }, { status: 400 });
  }
  const { body, ...request } = describeSignalCommand(command.data);
  return Response.json(
    await submitToApi(args, {
      ...request,
      failure: unreachable,
      schema: signalAnswerSchemas[command.data.intent],
      ...(body === undefined ? {} : { init: writeJson(body) }),
    }),
  );
}
