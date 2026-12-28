import type { Site } from '@swift-wing/shared';

const mostNames = 5;

export function describeRemoval(signals: Site['signals']) {
  const names = signals.slice(0, mostNames).map(({ name }) => `“${name}”`);
  const rest = signals.length - names.length;
  const parts = rest > 0 ? [...names, `${rest} more`] : names;
  if (parts.length === 0) {
    return 'No signal uses it. Leads you already found stay in your lists.';
  }
  const list = new Intl.ListFormat('en', { type: 'conjunction' }).format(parts);
  return `${signals.length === 1 ? 'The signal' : 'The signals'} ${list} ${signals.length === 1 ? 'uses' : 'use'} it and will find nobody new. Leads already found stay in your lists.`;
}
