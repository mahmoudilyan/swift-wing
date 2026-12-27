import { Outlet } from 'react-router';
import { describeError } from '../describe-error.ts';
import { PageError } from '../shell/page-error.tsx';
import type { Route } from './+types/app-page';

export function meta({ error }: Route.MetaArgs) {
  return [
    { title: error === undefined ? 'Swiftwing' : `${describeError(error).title} | Swiftwing` },
  ];
}

export default function AppPage() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} />;
}
