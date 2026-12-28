export function chooseGroups<Group>(
  groups: Readonly<Record<string, Group>>,
  names: string | undefined,
): Group[] {
  if (!names) {
    return Object.values(groups);
  }
  return names.split(',').map((name) => {
    const group = Object.hasOwn(groups, name) ? groups[name] : undefined;
    if (group === undefined) {
      throw new Error(
        `E2E_GROUPS has the unknown group "${name}". Use ${Object.keys(groups).join(', ')}.`,
      );
    }
    return group;
  });
}
