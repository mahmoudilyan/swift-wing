import type { TrackedSignal } from '@swift-wing/shared';
import { useState } from 'react';
import { sendSignalCommand } from './signal-commands.ts';

export function useSignalSwitches(refresh: () => Promise<void>) {
  const [wanted, setWanted] = useState<Readonly<Record<string, boolean>>>({});
  const [problem, setProblem] = useState<string | null>(null);

  async function turn(signalId: string, enabled: boolean) {
    setWanted((current) => ({ ...current, [signalId]: enabled }));
    setProblem(null);
    const { error } = await sendSignalCommand({ intent: 'switch', signalId, enabled });
    if (error === undefined) {
      await refresh();
    } else {
      setProblem(error);
    }
    setWanted((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => key !== signalId)),
    );
  }

  return {
    problem,
    turn,
    isOn: ({ enabled, id }: TrackedSignal) => wanted[id] ?? enabled,
    isTurning: (id: string) => id in wanted,
  };
}
