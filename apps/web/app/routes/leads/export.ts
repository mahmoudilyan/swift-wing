import { selectionRequestSchema } from '@swift-wing/shared';
import { redirect } from 'react-router';
import { z } from 'zod';
import { openFromApi, writeJson } from '../../call-api.server.ts';
import type { Route } from './+types/export';

const formSchema = z.object({
  selection: z.string().transform((text, context): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue({ code: 'custom', message: 'The selection is not valid.' });
      return z.NEVER;
    }
  }),
});

function readSelection(form: FormData) {
  const fields = formSchema.safeParse(Object.fromEntries(form));
  return fields.success ? selectionRequestSchema.safeParse(fields.data).data : undefined;
}

function pickHeaders(response: Response) {
  return Object.fromEntries(
    ['content-type', 'content-disposition', 'cache-control'].flatMap((name) => {
      const value = response.headers.get(name);
      return value === null ? [] : [[name, value]];
    }),
  );
}

export function loader({ params }: Route.LoaderArgs) {
  return redirect(`/lists/${encodeURIComponent(params.listId)}`);
}

export async function action(args: Route.ActionArgs) {
  const list = `/lists/${encodeURIComponent(args.params.listId)}`;
  const failed = redirect(`${list}?export=failed`);
  const body = readSelection(await args.request.formData());
  if (body === undefined) {
    return failed;
  }
  const response = await openFromApi(args, `${list}/export`, {
    method: 'POST',
    signal: args.request.signal,
    ...writeJson(body),
  }).catch((error: unknown) => {
    if (error instanceof Response) {
      throw error;
    }
    console.error(error);
    return null;
  });
  return response?.ok === true
    ? new Response(response.body, { headers: pickHeaders(response) })
    : failed;
}
