type State = 'fieldStart' | 'quoted' | 'closed' | 'unquoted';

const separators = [',', ';', '\t'];

const stateAfterQuote: Record<State, State> = {
  fieldStart: 'quoted',
  quoted: 'closed',
  closed: 'quoted',
  unquoted: 'unquoted',
};

function findNextState(state: State, character: string): State {
  if (character === '"') {
    return stateAfterQuote[state];
  }
  if (state === 'quoted') {
    return state;
  }
  if (separators.includes(character)) {
    return 'fieldStart';
  }
  return state === 'fieldStart' && character === ' ' ? state : 'unquoted';
}

function findHeaderStart(text: string) {
  return text.lastIndexOf('\n', text.search(/\S/)) + 1;
}

export function findSeparator(text: string) {
  const counts = new Map(separators.map((separator) => [separator, 0]));
  let state: State = 'fieldStart';
  for (let position = findHeaderStart(text); position < text.length; position += 1) {
    const character = text.charAt(position);
    const count = counts.get(character);
    if (state !== 'quoted' && character === '\n') {
      break;
    }
    if (state !== 'quoted' && count !== undefined) {
      counts.set(character, count + 1);
    }
    state = findNextState(state, character);
  }
  const [most] = [...counts].toSorted(([, a], [, b]) => b - a);
  return most?.[0] ?? ',';
}
