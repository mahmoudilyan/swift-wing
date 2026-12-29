import { createPlatforms } from '../create-platforms.ts';
import type { Platforms } from '../create-platforms.ts';
import type { PlatformReport } from '../http.ts';
import type { PlatformName } from '../platform-error.ts';
import { readConnectionSettings } from '../platform-settings.ts';
import { buildRedirectUrl, finishSignIn, startSignIn } from '../sign-in.ts';
import { approveSignIn } from './approve-sign-in.ts';
import { startFakePlatforms } from './fake-platforms.ts';

const appUrl = 'http://localhost:5173';

export function createClock(start: string) {
  let time = Date.parse(start);
  return {
    now: () => new Date(time),
    move: (ms: number) => {
      time += ms;
    },
  };
}

type RequiredPlatforms = { [Name in keyof Platforms]-?: NonNullable<Platforms[Name]> };

function requirePlatforms({ calendly, linkedin, meta, google_ads, hubspot, slack }: Platforms) {
  if (!linkedin || !meta || !google_ads || !hubspot || !slack || !calendly) {
    throw new Error('Not all set up');
  }
  const platforms: RequiredPlatforms = {
    ...{ linkedin, meta, google_ads, hubspot, slack, calendly },
  };
  return platforms;
}

export async function startFakeSession(environment: Record<string, string> = {}) {
  const clock = createClock('2026-12-27T09:00:00Z');
  const fake = await startFakePlatforms({ now: clock.now });
  const reports: PlatformReport[] = [];
  const settings = readConnectionSettings({
    APP_URL: appUrl,
    CONNECTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    ...fake.environment,
    ...environment,
  });
  const platforms = requirePlatforms(
    createPlatforms(settings, {
      fetch: globalThis.fetch,
      now: clock.now,
      report: (report) => {
        reports.push(report);
      },
    }),
  );

  async function finish(platform: PlatformName) {
    const { oauth } = platforms[platform];
    const redirectUrl = buildRedirectUrl({ appUrl, platform });
    const { url, codeVerifier } = startSignIn({ oauth, redirectUrl });
    const { code } = await approveSignIn(url);
    if (code === undefined) throw new Error('No code');
    return finishSignIn({ oauth, code, redirectUrl, codeVerifier });
  }

  async function signIn(platform: PlatformName) {
    const finished = await finish(platform);
    if (finished.outcome !== 'signed_in') throw new Error(finished.outcome);
    return finished;
  }

  return { ...platforms, clock, fake, finish, platforms, reports, signIn };
}

export type FakeSession = Awaited<ReturnType<typeof startFakeSession>>;
