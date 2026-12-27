import { useEffect, useState } from 'react';

const shownFor = 10_000;

export function useMessage(start: string) {
  const [message, setMessage] = useState(start);
  useEffect(() => {
    if (message === '') {
      return;
    }
    const timer = setTimeout(() => {
      setMessage('');
    }, shownFor);
    return () => {
      clearTimeout(timer);
    };
  }, [message]);
  return [message, setMessage] as const;
}
