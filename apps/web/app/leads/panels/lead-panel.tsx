import type { LeadDetail, ListColumn } from '@swift-wing/shared';
import { Button, FactList, FactRow, PanelSection, SidePanel } from '@swift-wing/ui';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { formatNumber } from '../../format-count.ts';
import { nameLead } from '../describe-cell.ts';
import { useList } from '../list-context.tsx';
import { PhoneLead } from '../phone/phone-lead.tsx';
import { describeLookup, listFacts } from './describe-lookup.ts';
import type { LookupView } from './describe-lookup.ts';
import classes from './lead-panel.module.css';
import panelClasses from './panel.module.css';
import { RetryButton } from './retry-button.tsx';
import { useClosing } from './use-closing.ts';
import { useLeadDetail } from './use-lead-detail.ts';
import { ValueEditor } from './value-editor.tsx';

type AnswerPartProps = {
  column: ListColumn;
  detail: LeadDetail;
  view: LookupView;
  onChanged: () => Promise<void>;
};

function AnswerPart({ column, detail: { lead }, view, onChanged }: AnswerPartProps) {
  const { state } = useList();
  const [isEditing, setIsEditing] = useState(false);
  const canChange = !state.head.isLive;
  if (isEditing) {
    return (
      <PanelSection>
        <ValueEditor
          label={column.name}
          leadId={lead.id}
          columnId={column.id}
          value={lead.values[String(column.key)] ?? ''}
          onDone={() => {
            setIsEditing(false);
            void onChanged();
          }}
        />
      </PanelSection>
    );
  }
  return (
    <PanelSection>
      <p className={panelClasses['value']}>{view.value}</p>
      {view.note !== null && <p className={panelClasses['note']}>{view.note}</p>}
      {canChange && (view.canRetry || view.canEdit) && (
        <div className={classes['actions']}>
          {view.canRetry && <RetryButton lead={lead} column={column} onRetried={onChanged} />}
          {view.canEdit && (
            <Button
              variant="quiet"
              onClick={() => {
                setIsEditing(true);
              }}
            >
              Edit value
            </Button>
          )}
        </div>
      )}
    </PanelSection>
  );
}

function LookupParts({ lookup }: Pick<LookupView, 'lookup'>) {
  const facts = listFacts(lookup);
  const inputs = lookup?.inputs ?? [];
  return (
    <>
      {inputs.length > 0 && (
        <PanelSection title="Looked up with">
          <FactList>
            {inputs.map(({ label, value }) => (
              <FactRow key={label} name={label}>
                {value}
              </FactRow>
            ))}
          </FactList>
        </PanelSection>
      )}
      {facts.length > 0 && (
        <PanelSection>
          <FactList>
            {facts.map(({ isTotal, name, value }) => (
              <FactRow key={name} name={name} isTotal={isTotal}>
                {value}
              </FactRow>
            ))}
          </FactList>
        </PanelSection>
      )}
    </>
  );
}

function focusActiveCell() {
  const { activeElement } = document;
  if (activeElement === document.body || activeElement?.closest('[role="grid"]') !== null) {
    document
      .querySelector<HTMLElement>('[role="grid"] [tabindex="0"]')
      ?.focus({ preventScroll: true });
  }
}

export function LeadPanel({ loaded }: { loaded: LeadDetail }) {
  const { state } = useList();
  const close = useClosing();
  const [searchParams] = useSearchParams();
  const { detail, refresh } = useLeadDetail(loaded);
  const { columns } = state.head;
  const enriched = columns.filter(({ kind }) => kind === 'waterfall');
  const column = enriched.find(({ id }) => id === searchParams.get('column')) ?? enriched[0];
  const { lead } = detail;
  const place = `lead ${formatNumber(lead.number)}`;

  useEffect(() => focusActiveCell, []);

  return (
    <>
      <div className={classes['wide']}>
        <SidePanel
          title={nameLead(lead, columns)}
          note={column === undefined ? place : `${column.name}, ${place}`}
          onClose={close}
        >
          {column === undefined ? (
            <PanelSection>
              <p className={panelClasses['note']}>
                This list has no enrichment column. Add one to look up values.
              </p>
            </PanelSection>
          ) : (
            <Lookup
              key={`${lead.id} ${column.id}`}
              column={column}
              detail={detail}
              onChanged={refresh}
            />
          )}
        </SidePanel>
      </div>
      <PhoneLead detail={detail} onChanged={refresh} />
    </>
  );
}

function Lookup({ column, detail, onChanged }: Omit<AnswerPartProps, 'view'>) {
  const view = describeLookup(detail, column);
  return (
    <>
      <AnswerPart column={column} detail={detail} view={view} onChanged={onChanged} />
      <LookupParts lookup={view.lookup} />
    </>
  );
}
