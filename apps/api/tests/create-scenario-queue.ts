export type Scenario = { name: string; isReadOnly: boolean };

export function createScenarioQueue<Wanted extends Scenario, Result>(
  prepare: (scenario: Wanted) => Promise<Result>,
) {
  let last: Promise<unknown> = Promise.resolve();
  let shared: { name: string; result: Promise<Result> } | undefined;

  return async (scenario: Wanted) => {
    if (scenario.isReadOnly && shared?.name === scenario.name) {
      return shared.result;
    }
    const before = last;
    const result = Promise.allSettled([before]).then(() => prepare(scenario));
    last = result;
    shared = scenario.isReadOnly ? { name: scenario.name, result } : undefined;
    try {
      return await result;
    } catch (error) {
      if (shared?.result === result) {
        shared = undefined;
      }
      throw error;
    }
  };
}
