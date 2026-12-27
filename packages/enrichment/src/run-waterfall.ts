export async function runWaterfall<Step, End>(
  steps: readonly Step[],
  tryStep: (step: Step) => Promise<End | null>,
): Promise<End | null> {
  for (const step of steps) {
    const end = await tryStep(step);
    if (end !== null) {
      return end;
    }
  }
  return null;
}
