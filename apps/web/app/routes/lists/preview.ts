import { companyPreviewSchema, leadPreviewSchema, searchPreviewSchema } from '@swift-wing/shared';
import { forwardBody, submitToApi } from '../../call-api.server.ts';
import type { Route } from './+types/preview';

const failure = 'We could not count the people.';
const companyFailure = 'We could not count the companies.';

function answer(value: object) {
  return Response.json(value, { headers: { 'cache-control': 'no-store' } });
}

export async function loader(args: Route.LoaderArgs) {
  const { search = '', source, ...leaveOut } = Object.fromEntries(args.url.searchParams);
  if (source === 'companies') {
    return answer(
      await submitToApi(args, {
        failure: companyFailure,
        method: 'GET',
        path: `/companies/search/${encodeURIComponent(search)}`,
        schema: companyPreviewSchema,
        init: { signal: args.request.signal },
      }),
    );
  }
  const parameters = new URLSearchParams(leaveOut).toString();
  return answer(
    await submitToApi(args, {
      failure,
      method: 'GET',
      path: `/people-searches/${encodeURIComponent(search)}?${parameters}`,
      schema: searchPreviewSchema,
      init: { signal: args.request.signal },
    }),
  );
}

export async function action(args: Route.ActionArgs) {
  const init = { ...forwardBody(args.request), signal: args.request.signal };
  if (args.url.searchParams.get('source') === 'companies') {
    return answer(
      await submitToApi(args, {
        failure: companyFailure,
        path: '/companies/search',
        schema: companyPreviewSchema,
        init,
      }),
    );
  }
  return answer(
    args.url.searchParams.get('source') === 'leads'
      ? await submitToApi(args, {
          failure,
          path: '/leads/preview',
          schema: leadPreviewSchema,
          init,
        })
      : await submitToApi(args, {
          failure,
          path: '/people-searches',
          schema: searchPreviewSchema,
          init,
        }),
  );
}
