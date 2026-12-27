const changedFile = 'If you changed the file, choose it again.';

export const checkFailure = `We could not send the file. Check your connection. ${changedFile}`;
export const importFailure = `Try again: a file is never imported twice. ${changedFile}`;

export function describeImportFailure(error: string) {
  return error === importFailure
    ? { title: 'We lost the connection', text: error }
    : { title: 'Nothing was imported', text: error };
}
