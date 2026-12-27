export function buildUrl(
  base: string,
  path: string,
  query: Readonly<Record<string, string | undefined>> = {},
) {
  const url = new URL(`${base.replace(/\/+$/, '')}${path}`);
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(name, value);
  }
  return url;
}
