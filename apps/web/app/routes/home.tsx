import displayFont from '@swift-wing/ui/fonts/special-gothic-expanded-one-regular.woff2?url';
import textFont from '@swift-wing/ui/fonts/special-gothic-variable.woff2?url';
import { appOrigin } from '../app-origin.server.ts';
import { describePage } from '../landing/describe-page.ts';
import { LandingPage } from '../landing/landing-page.tsx';
import type { Route } from './+types/home';

export function loader() {
  return { origin: appOrigin };
}

export function links() {
  return [displayFont, textFont].map((href) => ({
    rel: 'preload',
    href,
    as: 'font' as const,
    type: 'font/woff2',
    crossOrigin: 'anonymous' as const,
  }));
}

export function meta({ loaderData }: Route.MetaArgs) {
  return describePage(loaderData.origin);
}

export default function Home() {
  return <LandingPage />;
}
