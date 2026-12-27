function writeSorted(value: unknown) {
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === 'object' && item !== null && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).toSorted(([left], [right]) => left.localeCompare(right)),
        )
      : item,
  );
}

export function isSame(left: object, right: object) {
  return left === right || writeSorted(left) === writeSorted(right);
}
