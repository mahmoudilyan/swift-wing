import type { DataSourceStatus } from '@swift-wing/shared';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { DataSourceProvider, SampleDataNotice } from './data-source.tsx';

afterEach(cleanup);

test.each<[DataSourceStatus, number]>([
  [{ mode: 'sample', isSample: true }, 1],
  [{ mode: 'off', isSample: true }, 1],
  [{ mode: 'live', isSample: false }, 0],
  [{ mode: 'off', isSample: false }, 0],
])('%j shows the label %s times', (dataSource, count) => {
  render(
    <DataSourceProvider value={dataSource}>
      <SampleDataNotice />
    </DataSourceProvider>,
  );

  expect(screen.queryAllByRole('region', { name: 'Sample data' })).toHaveLength(count);
});
