import type { Lead, ListColumn } from '@swift-wing/shared';
import { Button } from '@swift-wing/ui';
import { useState } from 'react';
import { useList } from '../list-context.tsx';

type RetryButtonProps = { lead: Lead; column: ListColumn; onRetried: () => Promise<void> };

export function RetryButton({ lead, column, onRetried }: RetryButtonProps) {
  const { runs } = useList();
  const [isBusy, setIsBusy] = useState(false);

  async function retry() {
    setIsBusy(true);
    await runs.retryCell(lead, column);
    await onRetried();
    setIsBusy(false);
  }

  return (
    <Button icon="retry" isBusy={isBusy} onClick={() => void retry()}>
      Try again
    </Button>
  );
}
