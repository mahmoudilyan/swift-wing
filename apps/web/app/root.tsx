import { ClerkProvider } from '@clerk/react-router';
import { clerkMiddleware, rootAuthLoader } from '@clerk/react-router/server';
import { ColorSchemeScript, mantineHtmlProps } from '@mantine/core';
import { SwiftwingProvider } from '@swift-wing/ui';
import '@swift-wing/ui/styles.css';
import type { ReactNode } from 'react';
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLocation,
} from 'react-router';
import type { Route } from './+types/root';
import { clerkAppearance } from './clerk-appearance.ts';
import { AppHeader } from './components/app-header.tsx';
import { ErrorPage } from './components/error-page.tsx';

export const middleware: Route.MiddlewareFunction[] = [
  clerkMiddleware({ signInUrl: '/sign-in', signUpUrl: '/sign-up' }),
];

export async function loader(args: Route.LoaderArgs) {
  return rootAuthLoader(args);
}

function isMissingPage(error: unknown) {
  return isRouteErrorResponse(error) && error.status === 404;
}

type LayoutProps = {
  children: ReactNode;
};

export function meta({ error }: Route.MetaArgs) {
  if (error === undefined) {
    return [{ title: 'Swiftwing' }];
  }
  return [
    { title: `${isMissingPage(error) ? 'Page not found' : 'Something went wrong'} | Swiftwing` },
  ];
}

export function Layout({ children }: LayoutProps) {
  return (
    <html lang="en" {...mantineHtmlProps}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <ColorSchemeScript defaultColorScheme="auto" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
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
  const { pathname } = useLocation();
  return (
    <ClerkProvider loaderData={loaderData} appearance={clerkAppearance}>
      {pathname !== '/' && <AppHeader />}
      <Outlet />
    </ClerkProvider>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ErrorPage isMissing={isMissingPage(error)} />;
}
