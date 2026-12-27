import type { WorkflowPlace } from '@swift-wing/shared';
import { PanelSection, SearchField, SidePanel, StepChoice } from '@swift-wing/ui';
import { useEffect, useRef, useState } from 'react';
import { useBuilderPage } from '../builder/builder-context.ts';
import { listStepChoices } from '../builder/step-choices.ts';
import type { Canvas } from '../canvas/canvas-context.ts';
import { describePlace } from '../describe-place.ts';
import { PanelText } from './fields.tsx';
import classes from './panel.module.css';

type AddStepPanelProps = { place: WorkflowPlace; grab: Canvas['grab'] };

export function AddStepPanel({ grab, place }: AddStepPanelProps) {
  const { close, definition, edits, names, options } = useBuilderPage();
  const [search, setSearch] = useState('');
  const field = useRef<HTMLDivElement>(null);
  const groups = listStepChoices(options, search);

  useEffect(() => {
    field.current?.querySelector('input')?.focus({ preventScroll: true });
  }, []);

  return (
    <SidePanel
      covers="phone"
      title="Add a step"
      note={describePlace(definition, place, names)}
      onClose={close}
      tools={
        <div ref={field}>
          <SearchField
            isWide
            label="Search steps"
            placeholder="Search steps"
            value={search}
            onChange={setSearch}
          />
        </div>
      }
    >
      {groups.length === 0 && (
        <PanelSection>
          <PanelText>{`No step matches "${search.trim()}".`}</PanelText>
        </PanelSection>
      )}
      {groups.map(({ choices, title }) => (
        <PanelSection key={title} isCompact title={title}>
          <div className={classes['choices']}>
            {choices.map(({ isSetUp, kind, ...choice }) => (
              <StepChoice
                key={kind}
                {...choice}
                disabled={!isSetUp}
                onPointerDown={grab({ kind: 'choice', choice: kind, name: choice.name })}
                onClick={() => {
                  edits.addStep(kind, place);
                }}
              />
            ))}
          </div>
        </PanelSection>
      ))}
    </SidePanel>
  );
}
