import { ClerkProvider } from '@clerk/react-router';
import { clerkMiddleware, rootAuthLoader } from '@clerk/react-router/server';
import { ColorSchemeScript, mantineHtmlProps, SwiftwingProvider } from '@swift-wing/ui';
import fontUrl from '@swift-wing/ui/fonts/special-gothic-variable.woff2?url';
import '@swift-wing/ui/styles.css';
import type { ReactNode } from 'react';
import { Links, Meta, Outlet, Scripts, ScrollRestoration, useLocation } from 'react-router';
import type { Route } from './+types/root';
import { clerkAppearance } from './clerk-appearance.ts';
import { signInWords, signUpWords } from './clerk-localization.ts';
import { ErrorPage } from './components/error-page.tsx';
import { describeError } from './describe-error.ts';
import { guardRequest, isOutsideSessions } from './guard-request.server.ts';
import { protectAnswer } from './protect-answer.server.ts';

const recogniseUser = clerkMiddleware({ signInUrl: '/sign-in', signUpUrl: '/sign-up' });

export const middleware: Route.MiddlewareFunction[] = [
  protectAnswer,
  guardRequest,
  (args, next) => (isOutsideSessions(args.url.pathname) ? next() : recogniseUser(args, next)),
];

export async function loader(args: Route.LoaderArgs) {
  return rootAuthLoader(args);
}

type LayoutProps = {
  children: ReactNode;
};

export function links() {
  return [
    { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
    { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
    { rel: 'preload', as: 'font', type: 'font/woff2', crossOrigin: 'anonymous', href: fontUrl },
  ];
}

export function meta({ error }: Route.MetaArgs) {
  return [
    { title: error === undefined ? 'Swiftwing' : `${describeError(error).title} | Swiftwing` },
  ];
}

export function Layout({ children }: LayoutProps) {
  return (
    <html lang="en" {...mantineHtmlProps}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light" />
        <meta name="theme-color" content="#ffffff" />
        <ColorSchemeScript forceColorScheme="light" />
        <Meta />
        <Links />
      </head>
      <body>
        <SwiftwingProvider>{children}</SwiftwingProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function Root({ loaderData }: Route.ComponentProps) {
  const isSigningUp = useLocation().pathname.startsWith('/sign-up');
  return (
    <ClerkProvider
      loaderData={loaderData}
      appearance={clerkAppearance}
      localization={isSigningUp ? signUpWords : signInWords}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/lists"
      signUpFallbackRedirectUrl="/lists"
      afterSignOutUrl="/"
    >
      <Outlet />
    </ClerkProvider>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ErrorPage error={error} />;
}
