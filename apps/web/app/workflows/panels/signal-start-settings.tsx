import type { WorkflowOptions, WorkflowStart } from '@swift-wing/shared';
import { FactList, FactRow, PanelSection } from '@swift-wing/ui';
import { formatCount, formatNumber } from '../../format-count.ts';
import { useBuilderPage } from '../builder/builder-context.ts';
import { ChoiceField, Field, PanelText } from './fields.tsx';

type SignalStart = Extract<WorkflowStart, { type: 'signal_happens' }>;
type SignalOption = WorkflowOptions['signals'][number];

const anySignal = 'any';

export function describeSignalChoice(signal: SignalOption | undefined) {
  if (signal === undefined) {
    return 'Starts with every signal you track.';
  }
  return signal.enabled
    ? signal.watches
    : `${signal.watches}. This signal is off, so nothing starts.`;
}

export function describeRest(signal: SignalOption | undefined) {
  if (signal === undefined) {
    return 'As long after the first one as each signal says.';
  }
  return signal.restDays === 0
    ? 'Every time the signal comes in.'
    : `After ${formatCount(signal.restDays, 'day')}. The signal holds back what comes in before that.`;
}

function countCompanies(count: number) {
  return `${formatNumber(count)} ${count === 1 ? 'company' : 'companies'}`;
}

export function sumMonth(signals: readonly SignalOption[], signalId: string | null) {
  const counted = signals.filter(({ id }) => signalId === null || id === signalId);
  return {
    wentIn: counted.reduce((sum, { month }) => sum + month.wentIn, 0),
    leftOut: counted.reduce((sum, { month }) => sum + month.leftOut, 0),
  };
}

function SignalField({ start }: { start: SignalStart }) {
  const { edits, options, problems } = useBuilderPage();
  const { signals } = options;
  const { signalId } = start;
  const isGone = signalId !== null && !signals.some(({ id }) => id === signalId);
  return (
    <Field name="signalId">
      <ChoiceField
        label="Signal"
        isLabelHidden
        isSearchable
        options={[
          { value: anySignal, label: 'Any signal' },
          ...signals.map(({ id, name }) => ({ value: id, label: name })),
        ]}
        value={isGone ? null : (signalId ?? anySignal)}
        placeholder={isGone ? 'A deleted signal' : 'Choose a signal'}
        error={problems.errorOf(null, 'signalId')}
        onChange={(value) => {
          edits.changeStart({ ...start, signalId: value === anySignal ? null : value });
        }}
      />
    </Field>
  );
}

export function SignalStartSettings({ start }: { start: SignalStart }) {
  const { signals } = useBuilderPage().options;
  const { signalId } = start;
  const chosen = signals.find(({ id }) => id === signalId);
  const isGone = signalId !== null && chosen === undefined;
  const month = sumMonth(signals, signalId);
  return (
    <>
      <PanelSection title="Signal">
        <SignalField start={start} />
        {!isGone && <PanelText>{describeSignalChoice(chosen)}</PanelText>}
      </PanelSection>
      {!isGone && (
        <PanelSection title="Start again for the same company">
          <PanelText>{describeRest(chosen)}</PanelText>
        </PanelSection>
      )}
      <PanelSection title="This month">
        <FactList>
          <FactRow name="Went in">{countCompanies(month.wentIn)}</FactRow>
          <FactRow name="Left out">{countCompanies(month.leftOut)}</FactRow>
        </FactList>
      </PanelSection>
    </>
  );
}
