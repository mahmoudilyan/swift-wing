import type { EnrichmentOptions } from '@swift-wing/shared';
import { useState } from 'react';
import { ChooseColumn } from './choose-column.tsx';
import type { ColumnSearch } from './choose-column.tsx';
import { SetUpColumn } from './set-up-column.tsx';
import { useClosing } from './use-closing.ts';
import { useNewColumn } from './use-new-column.ts';

export function AddColumnPanel({ loaded }: { loaded: EnrichmentOptions }) {
  const close = useClosing();
  const column = useNewColumn(loaded);
  const [search, setSearch] = useState<ColumnSearch>({ group: 'all', search: '' });
  const [lastChosen, setLastChosen] = useState<string | null>(null);

  if (column.chosen !== undefined) {
    return (
      <SetUpColumn
        options={loaded}
        option={column.chosen}
        column={column}
        onBack={column.leave}
        onClose={close}
      />
    );
  }
  return (
    <ChooseColumn
      options={loaded}
      search={search}
      problem={column.problem}
      lastChosen={lastChosen}
      onSearch={setSearch}
      onChoose={(output) => {
        setLastChosen(output);
        column.choose(output);
      }}
      onClose={close}
    />
  );
}
