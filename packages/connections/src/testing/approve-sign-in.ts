export async function approveSignIn(signInUrl: string) {
  const response = await fetch(signInUrl, { redirect: 'manual' });
  const location = response.headers.get('location');
  if (response.status !== 302 || location === null) {
    throw new Error(`The fake sign-in page answered ${response.status}`);
  }
  const callback = new URL(location);
  const read = (name: string) => callback.searchParams.get(name) ?? undefined;
  return { code: read('code'), error: read('error'), state: read('state') };
}
