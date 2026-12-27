export function takeFirst<Item>(items: readonly Item[]) {
  const [first] = items;
  if (first === undefined) {
    throw new Error('Nothing was created');
  }
  return first;
}
