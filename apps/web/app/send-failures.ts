const changedFile = 'If you changed the file, choose it again.';
const uncertainTable =
  'We lost the connection, so the table may already exist. Look in Tables before you try again.';

export const previewFailure = `We could not send the file. Check your connection. ${changedFile}`;
export const importFailure = `${uncertainTable} ${changedFile}`;
export const emptyTableFailure = uncertainTable;

export function describeSendFailure(step: string | null) {
  if (step === 'preview') {
    return previewFailure;
  }
  return step === 'import' ? importFailure : emptyTableFailure;
}
