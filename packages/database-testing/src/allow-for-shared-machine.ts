export function allowForSharedMachine(limitMs: number) {
  return process.env['GITHUB_ACTIONS'] === 'true' ? limitMs * 1.5 : limitMs;
}
