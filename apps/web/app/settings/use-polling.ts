import { useEffect } from 'react';
import { useRevalidator } from 'react-router';

const pause = 3000;
const mostRounds = 10;

export function usePolling(isWaiting: boolean) {
  const { revalidate } = useRevalidator();
  useEffect(() => {
    if (!isWaiting) {
      return;
    }
    let rounds = 0;
    const timer = setInterval(() => {
      rounds += 1;
      if (rounds >= mostRounds) {
        clearInterval(timer);
      }
      void revalidate();
    }, pause);
    return () => {
      clearInterval(timer);
    };
  }, [isWaiting, revalidate]);
}
