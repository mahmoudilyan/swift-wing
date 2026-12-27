import { FileButton } from '@mantine/core';
import { Button, Dialog, Icon } from '@swift-wing/ui';
import { useId } from 'react';
import classes from './file-step.module.css';
import { useFileDrop } from './use-file-drop.ts';

const accepted = '.csv,.tsv,.txt,text/csv,text/plain,text/tab-separated-values';

type FileStepProps = {
  checkedFile: File | null;
  checkingFile: File | null;
  listName: string | null;
  problem: string | undefined;
  onChoose: (files: readonly File[]) => void;
  onClose: () => void;
  onContinue: () => void;
};

function FileWords({
  checkedFile,
  checkingFile,
}: Pick<FileStepProps, 'checkedFile' | 'checkingFile'>) {
  return (
    <>
      <span className={classes['icon']}>
        <Icon
          name={checkingFile === null ? 'file' : 'running'}
          isSpinning={checkingFile !== null}
          size={24}
        />
      </span>
      <span role="status" className={classes['words']}>
        {checkingFile === null
          ? (checkedFile?.name ?? 'Drop a CSV here')
          : `Checking ${checkingFile.name}`}
      </span>
    </>
  );
}

export function FileStep({
  checkedFile,
  checkingFile,
  listName,
  problem,
  onChoose,
  onClose,
  onContinue,
}: FileStepProps) {
  const isChecking = checkingFile !== null;
  const isOver = useFileDrop(isChecking ? null : onChoose);
  const noteId = useId();
  return (
    <Dialog
      isOpen
      startsAt="title"
      width={640}
      title={listName === null ? 'Import a CSV' : 'Import leads'}
      note={
        listName === null ? 'Each row becomes a lead.' : `Each row becomes a lead in ${listName}.`
      }
      onClose={onClose}
      footerNote="Up to 50,000 rows"
      actions={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={checkedFile === null || isChecking}
            onClick={onContinue}
          >
            Continue
          </Button>
        </>
      }
    >
      <div className={classes['drop']} data-over={isOver || undefined}>
        <FileWords checkedFile={checkedFile} checkingFile={checkingFile} />
        <FileButton
          accept={accepted}
          inputProps={{
            'aria-label': 'CSV file',
            onClick: (event) => {
              event.currentTarget.value = '';
            },
          }}
          onChange={(file) => {
            if (file !== null) {
              onChoose([file]);
            }
          }}
        >
          {({ onClick }) => (
            <Button disabled={isChecking} aria-describedby={noteId} onClick={onClick}>
              {checkedFile === null ? 'Choose a file' : 'Choose another file'}
            </Button>
          )}
        </FileButton>
      </div>
      {problem !== undefined && !isChecking && (
        <p role="alert" className={classes['problem']}>
          <span className={classes['problemIcon']}>
            <Icon name="failed" />
          </span>
          {problem}
        </p>
      )}
      <p id={noteId} className={classes['note']}>
        Every row needs a name, and a company or a website. The first row should name the columns.
      </p>
    </Dialog>
  );
}
