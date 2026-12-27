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
} from 'react-router';
import type { Route } from './+types/root';

type LayoutProps = {
  children: ReactNode;
};

export function meta({ error }: Route.MetaArgs) {
  if (error === undefined) {
    return [{ title: 'Swiftwing' }];
  }
  const isMissing = isRouteErrorResponse(error) && error.status === 404;
  return [{ title: `${isMissing ? 'Page not found' : 'Something went wrong'} | Swiftwing` }];
}

export function Layout({ children }: LayoutProps) {
  return (
    <html lang="en" {...mantineHtmlProps}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <ColorSchemeScript defaultColorScheme="auto" />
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

export default function Root() {
  return <Outlet />;
}
