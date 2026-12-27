const changedFile = 'If you changed the file, choose it again.';
const uncertainList =
  'We lost the connection, so the list may already exist. Look in Lists before you try again.';

export const previewFailure = `We could not send the file. Check your connection. ${changedFile}`;
export const importFailure = `${uncertainList} ${changedFile}`;
export const emptyListFailure = uncertainList;

export function describeSendFailure(step: string | null) {
  if (step === 'preview') {
    return previewFailure;
  }
  return step === 'import' ? importFailure : emptyListFailure;
}
