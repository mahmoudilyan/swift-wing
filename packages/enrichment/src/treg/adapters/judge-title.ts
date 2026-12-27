import { isSamePerson, readUsableInputs } from '../../usable-inputs.ts';
import type { EnrichmentInputs } from '../../usable-inputs.ts';
import { cleanText } from '../clean-text.ts';
import type { AdapterAnswer } from './lookup-adapter.ts';

const maximumTitleLength = 200;

export function isSomebodyElse(name: string | null | undefined, inputs: EnrichmentInputs) {
  const usable = readUsableInputs(inputs);
  return usable.linkedin_url === undefined && !isSamePerson(inputs.name ?? '', name ?? '');
}

export function judgeTitle(
  person: { name?: string | null | undefined; title?: string | null | undefined },
  inputs: EnrichmentInputs,
): AdapterAnswer {
  const title = cleanText(person.title);
  const isUsable = title !== '' && title.length <= maximumTitleLength;
  return isUsable && !isSomebodyElse(person.name, inputs)
    ? { kind: 'found', value: title, verification: null }
    : { kind: 'rejected' };
}
