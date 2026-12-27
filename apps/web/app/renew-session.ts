import { getToken } from '@clerk/react-router';

const longestWait = 5000;

export async function renewSession() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const patience = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, longestWait);
  });
  const renewed = getToken().then(
    () => undefined,
    () => undefined,
  );
  await Promise.race([renewed, patience]);
  clearTimeout(timer);
}
