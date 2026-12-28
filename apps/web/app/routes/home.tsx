import displayFont from '@swift-wing/ui/fonts/special-gothic-expanded-one-regular.woff2?url';
import { appOrigin } from '../app-origin.server.ts';
import { describePage } from '../landing/describe-page.ts';
import { LandingPage } from '../landing/landing-page.tsx';
import type { Route } from './+types/home';

export function loader() {
  return { origin: appOrigin };
}

export function links() {
  return [
    { rel: 'preload', as: 'font', type: 'font/woff2', crossOrigin: 'anonymous', href: displayFont },
  ];
}

export function meta({ loaderData }: Route.MetaArgs) {
  return describePage(loaderData.origin);
}

export default function Home() {
  return <LandingPage />;
}
