import { data } from 'react-router';
import { submitToApi, writeJson } from '../../call-api.server.ts';
import { unreachable } from '../../send-command.ts';
import { describeWorkflowCommand } from '../../workflows/workflow-command.server.ts';
import { workflowAnswerSchemas, workflowCommandSchema } from '../../workflows/workflow-commands.ts';
import type { Route } from './+types/commands';

export async function action(args: Route.ActionArgs) {
  const command = workflowCommandSchema.safeParse(await args.request.json());
  if (!command.success) {
    throw data({ error: 'The request is not valid.' }, { status: 400 });
  }
  const { body, ...request } = describeWorkflowCommand(command.data);
  return Response.json(
    await submitToApi(args, {
      ...request,
      failure: unreachable,
      schema: workflowAnswerSchemas[command.data.intent],
      ...(body === undefined ? {} : { init: writeJson(body) }),
    }),
  );
}
