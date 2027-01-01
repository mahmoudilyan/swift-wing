import type { EnrichmentOptions } from '@swift-wing/shared';
import {
  ColumnChoices,
  Notice,
  PanelSection,
  SearchField,
  SegmentedControl,
  SidePanel,
} from '@swift-wing/ui';
import { useEffect, useRef } from 'react';
import { groupTabs, listGroups } from './describe-options.ts';
import classes from './panel.module.css';

export type ColumnSearch = { group: string; search: string };

type ChooseColumnProps = {
  options: EnrichmentOptions;
  search: ColumnSearch;
  problem: string | null;
  lastChosen: string | null;
  onSearch: (search: ColumnSearch) => void;
  onChoose: (output: string) => void;
  onClose: () => void;
};

export function ChooseColumn({
  options,
  search,
  problem,
  lastChosen,
  onSearch,
  onChoose,
  onClose,
}: ChooseColumnProps) {
  const list = useRef<HTMLDivElement>(null);
  const groups = listGroups(options, search);
  const isSearching = search.search.trim() !== '';

  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-choice="${CSS.escape(lastChosen ?? '')}"]`)
      ?.focus();
  }, [lastChosen]);

  return (
    <SidePanel
      title="Add enrichment column"
      note="Prices are the most for one lead"
      onClose={onClose}
      tools={
        <div className={classes['find']}>
          <SearchField
            isWide
            label="Search columns"
            placeholder="Search columns"
            value={search.search}
            onChange={(text) => {
              onSearch({ ...search, search: text });
            }}
          />
          {!isSearching && (
            <SegmentedControl
              isWide
              hasOwnWidths
              label="Kind of column"
              options={groupTabs}
              value={search.group}
              onChange={(group) => {
                onSearch({ ...search, group });
              }}
            />
          )}
        </div>
      }
    >
      {problem !== null && <Notice isAnnounced title={problem} />}
      <div ref={list}>
        <ColumnChoices groups={groups} onChoose={onChoose} />
      </div>
      <div role="status">
        {groups.length === 0 && (
          <PanelSection>
            <p className={classes['note']}>{`No column matches "${search.search.trim()}".`}</p>
          </PanelSection>
        )}
      </div>
    </SidePanel>
  );
}
