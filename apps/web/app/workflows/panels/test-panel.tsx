import { formatCredits, leadOptionsSchema } from '@swift-wing/shared';
import type { WorkflowTest } from '@swift-wing/shared';
import { Button, FactList, FactRow, Icon, PanelSection, SidePanel } from '@swift-wing/ui';
import { useState } from 'react';
import { useBuilderPage } from '../builder/builder-context.ts';
import { isSame } from '../builder/is-same.ts';
import { keepTestedLead, readTestedLead } from '../builder/tested-lead.ts';
import type { TestedLead } from '../builder/tested-lead.ts';
import { describeTestLines, nameLead } from '../describe-test.ts';
import { findMostCredits } from '../find-most-credits.ts';
import { ChoiceField, Fields, ListField, PanelText } from './fields.tsx';
import classes from './panel.module.css';
import { useRemote } from './use-remote.ts';

type LeadOption = { rowId: string; name: string; company: string };

function describeLead({ company, name }: LeadOption) {
  return name !== '' && company !== '' ? `${name}, ${company}` : nameLead({ name, company });
}

function writeAddress(sheetId: string | null, search: string) {
  return sheetId === null
    ? null
    : `/workflows/options/leads?${new URLSearchParams({ sheetId, search }).toString()}`;
}

function useLeads(sheetId: string | null, search: string) {
  const { hasFailed, value } = useRemote(writeAddress(sheetId, search), leadOptionsSchema);
  const leads = (value ?? []).map((lead): TestedLead => ({
    sheetId: sheetId ?? '',
    rowId: lead.rowId,
    label: describeLead(lead),
  }));
  return { hasFailed, leads, isEmpty: value?.length === 0 };
}

function putFirst(lead: TestedLead | undefined, leads: readonly TestedLead[]) {
  const isListed = leads.some(({ rowId }) => rowId === lead?.rowId);
  return lead === undefined || isListed ? leads : [lead, ...leads];
}

function useTestLead(sheetId: string | null) {
  const [chosen, setChosen] = useState<TestedLead | undefined>(readTestedLead);
  const [search, setSearch] = useState('');
  const all = useLeads(sheetId, '');
  const earlier = chosen?.sheetId === sheetId ? chosen : undefined;
  const lead = earlier ?? all.leads[0];
  const wanted = search === lead?.label ? '' : search.trim();
  const found = useLeads(wanted === '' ? null : sheetId, wanted);
  const options = wanted === '' ? putFirst(lead, all.leads) : found.leads;
  return {
    lead,
    options,
    isEmpty: all.isEmpty,
    hasFailed: all.hasFailed,
    setSearch,
    choose: (rowId: string) => {
      setChosen(options.find((option) => option.rowId === rowId));
    },
  };
}

const lineIcons = { check: 'check', dash: 'dash', failed: 'failed' } as const;

function TestResults({ result }: { result: WorkflowTest }) {
  const { definition, names, test } = useBuilderPage();
  const tested = test.run?.definition ?? definition;
  return (
    <>
      <PanelSection title="What happened">
        <ul role="list" className={classes['lines']}>
          {describeTestLines(tested, result, names).map(({ icon, key, words }) => (
            <li
              key={key}
              className={classes['line']}
              data-held={icon === 'dash' ? true : undefined}
              data-failed={icon === 'failed' ? true : undefined}
            >
              <Icon name={lineIcons[icon]} />
              <span>{words}</span>
            </li>
          ))}
        </ul>
        {!isSame(tested, definition) && (
          <PanelText>You changed the workflow after this test.</PanelText>
        )}
      </PanelSection>
      {result.status !== 'running' && (
        <PanelSection>
          <FactList>
            <FactRow name="Time">{`${(result.milliseconds / 1000).toFixed(1)} s`}</FactRow>
            <FactRow isTotal name="Total">
              {formatCredits(result.creditMicros)}
            </FactRow>
          </FactList>
        </PanelSection>
      )}
    </>
  );
}

function describeButton(isRunning: boolean, isTested: boolean) {
  if (isRunning) {
    return 'Testing';
  }
  return isTested ? 'Test again' : 'Run test';
}

function describePrice(most: number) {
  return most === 0 ? 'Uses no credits.' : `Uses up to ${formatCredits(most)}.`;
}

function useTestSheet() {
  const { definition, options } = useBuilderPage();
  const [ownSheetId, setOwnSheetId] = useState(() => readTestedLead()?.sheetId ?? null);
  const startSheetId = definition.start?.sheetId ?? null;
  const isOwnKnown = options.lists.some(({ id }) => id === ownSheetId);
  return {
    canChoose: startSheetId === null,
    sheetId: startSheetId ?? (isOwnKnown ? ownSheetId : null),
    setSheetId: setOwnSheetId,
  };
}

type LeadChoice = ReturnType<typeof useTestLead>;

function LeadField({ choice, isReady }: { choice: LeadChoice; isReady: boolean }) {
  const { choose, hasFailed, isEmpty, lead, options, setSearch } = choice;
  return isEmpty ? (
    <PanelText>This list has no leads to test with.</PanelText>
  ) : (
    <ChoiceField
      label="Lead"
      placeholder="Choose a lead"
      disabled={!isReady}
      options={options.map(({ label, rowId }) => ({ value: rowId, label }))}
      value={lead?.rowId ?? null}
      error={hasFailed ? 'We could not load the leads. Close this and try again.' : undefined}
      onChange={choose}
      onSearch={setSearch}
    />
  );
}

export function TestPanel() {
  const { actions, close, definition, options, test } = useBuilderPage();
  const { canChoose, setSheetId, sheetId } = useTestSheet();
  const choice = useTestLead(sheetId);
  const { isRunning, result } = test;
  const { isEmpty, lead } = choice;

  function run() {
    if (lead !== undefined) {
      keepTestedLead(lead);
      void actions.runTest({ sheetId: lead.sheetId, rowId: lead.rowId });
    }
  }

  return (
    <SidePanel
      covers="phone"
      title="Test with a lead"
      note="Nothing is sent or saved"
      onClose={close}
    >
      <PanelSection>
        <Fields>
          {canChoose && <ListField sheetId={sheetId} onChange={setSheetId} />}
          <LeadField choice={choice} isReady={sheetId !== null} />
        </Fields>
        {result === null && (
          <PanelText>{describePrice(findMostCredits(definition.steps, options.find))}</PanelText>
        )}
        <div>
          <Button
            icon={result === null ? 'play' : 'retry'}
            isBusy={isRunning}
            disabled={lead === undefined || isEmpty}
            onClick={run}
          >
            {describeButton(isRunning, result !== null)}
          </Button>
        </div>
      </PanelSection>
      {result !== null && <TestResults result={result} />}
    </SidePanel>
  );
}
