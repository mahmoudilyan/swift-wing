import type { WorkflowPlace } from '@swift-wing/shared';
import { NewStepSlot, StepLink, StepTarget } from '@swift-wing/ui';
import { useBuilderPage } from '../builder/builder-context.ts';
import { describeAdding, describePlace, writePlaceKey } from '../describe-place.ts';
import classes from './canvas.module.css';
import { useCanvas } from './canvas-context.ts';
import type { Moving } from './canvas-context.ts';

type PlaceLinkProps = {
  place: WorkflowPlace;
  isFaded?: boolean;
  isAfterFork?: boolean;
  isBeforeStep?: boolean;
};

function lower(words: string) {
  return words.charAt(0).toLowerCase() + words.slice(1);
}

type MoveTargetProps = { place: WorkflowPlace; moving: Moving; isCompact: boolean };

function MoveTarget({ isCompact, moving: { nearest, onChoose }, place }: MoveTargetProps) {
  const { definition, names } = useBuilderPage();
  const key = writePlaceKey(place);
  const choose = () => {
    onChoose?.(place);
  };
  return (
    <div
      className={isCompact ? classes['squeezed'] : undefined}
      data-place={key}
      data-accepts={key}
    >
      <StepTarget
        label={`Move here, ${lower(describePlace(definition, place, names))}`}
        isNearest={nearest === key}
        isCompact={isCompact}
        onChoose={onChoose === undefined ? undefined : choose}
      />
    </div>
  );
}

function AddLink({ isFaded, place }: { place: WorkflowPlace; isFaded: boolean }) {
  const { definition, names, open } = useBuilderPage();
  const { canEdit, moving } = useCanvas();
  const add = () => {
    open({ kind: 'add', place });
  };
  return (
    <div data-place={writePlaceKey(place)}>
      <StepLink
        isFaded={isFaded}
        label={describeAdding(definition, place, names)}
        onAdd={canEdit && moving === null ? add : undefined}
      />
    </div>
  );
}

export function PlaceLink({ isAfterFork, isBeforeStep, isFaded = false, place }: PlaceLinkProps) {
  const { moving, slot } = useCanvas();
  const key = writePlaceKey(place);
  const isSqueezed = isAfterFork === true && isBeforeStep === true;

  if (slot === key) {
    return (
      <>
        {isAfterFork !== true && <StepLink />}
        <div data-accepts={moving === null ? undefined : key}>
          <NewStepSlot />
        </div>
        <StepLink />
      </>
    );
  }
  if (moving?.places.has(key) === true) {
    return <MoveTarget place={place} moving={moving} isCompact={isSqueezed} />;
  }
  return isSqueezed ? null : <AddLink place={place} isFaded={isFaded} />;
}
