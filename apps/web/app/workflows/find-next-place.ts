import { listPlaces, listSteps } from '@swift-wing/shared';
import type { WorkflowDefinition } from '@swift-wing/shared';
import { writePlaceKey } from './describe-place.ts';

export function findNextPlace(
  definition: WorkflowDefinition,
  stepId: string,
  direction: 'up' | 'down',
) {
  const moving = listSteps(definition).find(({ step }) => step.id === stepId);
  if (moving === undefined) {
    return undefined;
  }
  const places = listPlaces(definition);
  const accepting = new Set(listPlaces(definition, stepId).map(writePlaceKey));
  const isAccepting = (place: (typeof places)[number]) => accepting.has(writePlaceKey(place));
  const own = places.findIndex((place) => writePlaceKey(place) === writePlaceKey(moving.place));
  return direction === 'down'
    ? places.slice(own + 1).find(isAccepting)
    : places.slice(0, own).findLast(isAccepting);
}
