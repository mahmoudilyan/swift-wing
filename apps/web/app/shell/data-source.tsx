import type { DataSourceStatus } from '@swift-wing/shared';
import { Notice } from '@swift-wing/ui';
import { createContext, useContext } from 'react';

const DataSourceContext = createContext<DataSourceStatus | null>(null);

export const DataSourceProvider = DataSourceContext;

export function useDataSource() {
  const dataSource = useContext(DataSourceContext);
  if (dataSource === null) {
    throw new Error('The data source is known only inside the app shell');
  }
  return dataSource;
}

export function SampleDataNotice({ className }: { className?: string | undefined }) {
  return (
    useDataSource().isSample && (
      <section aria-label="Sample data" className={className}>
        <Notice tone="plain" title="Sample data">
          People, emails and phone numbers found on this server are made up.
        </Notice>
      </section>
    )
  );
}
