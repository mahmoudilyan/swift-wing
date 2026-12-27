import { describeSignInProblem, platformLabels } from '@swift-wing/shared';
import { Brand, Button, EmptyState } from '@swift-wing/ui';
import { redirect } from 'react-router';
import classes from '../../components/error-page.module.css';
import { privateHeaders, requirePlatformName } from '../../connect/end-sign-in.server.ts';
import { accountsAddress, findEndAddress, signInEndSchema } from '../../connect/sign-in-end.ts';
import type { SignInEnd } from '../../connect/sign-in-end.ts';
import { useClosingWindow } from '../../connect/use-closing-window.ts';
import type { Route } from './+types/done';

export function headers() {
  return privateHeaders;
}

export function meta() {
  return [{ title: 'Connected accounts | Swiftwing' }];
}

export function loader({ params, url }: Route.LoaderArgs) {
  const platform = requirePlatformName(params);
  const { data: end } = signInEndSchema.safeParse({
    ...Object.fromEntries(url.searchParams),
    platform,
  });
  if (end === undefined) {
    throw redirect(accountsAddress);
  }
  return end;
}

function describeEnd({ outcome, platform, problem = 'unknown' }: SignInEnd) {
  const label = platformLabels[platform];
  switch (outcome) {
    case 'cancelled':
      return { title: `${label} was not connected`, text: 'You cancelled the sign-in.' };
    case 'choose_account':
      return { title: `You are signed in to ${label}`, text: 'Next, choose the ad account.' };
    case 'connected':
      return { title: `${label} is connected`, text: 'You can close this window.' };
    case 'failed':
      return {
        title: `${label} was not connected`,
        text: describeSignInProblem(platform, problem),
      };
  }
}

export default function Done({ loaderData: end }: Route.ComponentProps) {
  const { text, title } = describeEnd(end);
  const address = findEndAddress(end);
  useClosingWindow(end, address);
  return (
    <main className={classes['root']}>
      <Brand look="ink" />
      <EmptyState
        level={1}
        title={title}
        actions={
          <Button component="a" href={address}>
            Go on in Swiftwing
          </Button>
        }
      >
        {text}
      </EmptyState>
    </main>
  );
}
