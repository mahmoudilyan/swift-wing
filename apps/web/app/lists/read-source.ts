import type { PeopleSource } from './builder/edit-rules.ts';

export type LeadSource = PeopleSource | 'companies';

export const storeStart = '?technologies=salla,zid&countries=gulf';

export function readSource(parameters: URLSearchParams, isIntoList: boolean): LeadSource {
  const source = parameters.get('source');
  if (source === 'companies' || (source === null && parameters.has('technologies'))) {
    return 'companies';
  }
  return source === 'leads' && !isIntoList ? 'leads' : 'people';
}

export function writeSource(source: LeadSource): Record<string, string> {
  return source === 'people' ? {} : { source };
}
