import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';

function readParameters(parameters: URLSearchParams, names: readonly string[]) {
  return Object.fromEntries(
    names.flatMap((name) => {
      const value = parameters.get(name);
      return value === null ? [] : [[name, value]];
    }),
  );
}

export function useTakenParameters(names: readonly string[]): Record<string, string | undefined> {
  const [parameters, setParameters] = useSearchParams();
  const found = readParameters(parameters, names);
  const [taken, setTaken] = useState(found);
  const hasFound = Object.keys(found).length > 0;
  if (hasFound && JSON.stringify(found) !== JSON.stringify(taken)) {
    setTaken(found);
  }

  useEffect(() => {
    if (hasFound) {
      setParameters(
        (current) => {
          const rest = new URLSearchParams(current);
          for (const name of names) {
            rest.delete(name);
          }
          return rest;
        },
        { defaultShouldRevalidate: false, preventScrollReset: true, replace: true },
      );
    }
  }, [hasFound, names, setParameters]);

  return hasFound ? found : taken;
}
