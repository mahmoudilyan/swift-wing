import { siteScriptParameter } from '@swift-wing/shared';
import code from 'virtual:site-script';
import { appOrigin } from '../app-origin.server.ts';
import { forwardToApi } from '../call-api.server.ts';
import { createScriptAnswers } from '../site-script/create-script-answers.server.ts';
import type { Route } from './+types/site-script';

const answerScript = createScriptAnswers({
  code,
  loadSettings: (publicKey) => forwardToApi(`/site-scripts/${publicKey}`, {}),
  now: Date.now,
});

export function loader({ request, url }: Route.LoaderArgs) {
  return answerScript(request, {
    appUrl: appOrigin ?? url.origin,
    publicKey: url.searchParams.get(siteScriptParameter) ?? '',
  });
}
