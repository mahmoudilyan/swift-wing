import { Notice } from '@swift-wing/ui';
import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { SampleDataNotice, useDataSource } from './data-source.tsx';
import { useWorkspaceSummary } from './workspace-summary.tsx';

function useIsRestored() {
  const { pathname } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const wasRestored = searchParams.get('done') === 'restored';
  const [shownAt, setShownAt] = useState(wasRestored ? pathname : null);
  if (shownAt !== null && shownAt !== pathname) {
    setShownAt(null);
  }

  useEffect(() => {
    if (wasRestored) {
      setSearchParams({}, { replace: true });
    }
  }, [setSearchParams, wasRestored]);

  return shownAt === pathname;
}

export function ShellNotices({ className }: { className?: string | undefined }) {
  const { name } = useWorkspaceSummary();
  const { isSample } = useDataSource();
  const isRestored = useIsRestored();
  return (
    (isRestored || isSample) && (
      <div className={className}>
        {isRestored && (
          <div role="status">
            <Notice tone="plain" title={`${name} is back.`}>
              Turn your workflows on again when you are ready.
            </Notice>
          </div>
        )}
        <SampleDataNotice />
      </div>
    )
  );
}
