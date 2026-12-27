import { FileInput } from '@mantine/core';
import { Icon, Notice, VisuallyHidden } from '@swift-wing/ui';
import classes from './form-part.module.css';

type FileChooserProps = {
  error: string | undefined;
  file: File | null;
  isChecking: boolean;
  onChoose: (file: File | null) => void;
};

export function FileChooser({ error, file, isChecking, onChoose }: FileChooserProps) {
  return (
    <section aria-labelledby="import-title" className={classes['root']}>
      <h2 id="import-title">Import a CSV file</h2>
      <FileInput
        accept=".csv,.tsv,.txt,text/csv,text/plain,text/tab-separated-values"
        clearable
        clearButtonProps={{ 'aria-label': 'Remove file' }}
        fileInputProps={{
          onClick: (event) => {
            event.currentTarget.value = '';
          },
        }}
        description="The first line must hold the column names. Up to 25 MB, 50,000 rows and 500 columns."
        label="CSV file"
        placeholder="Choose a file"
        rightSection={isChecking ? <Icon name="running" isSpinning /> : undefined}
        value={file}
        onChange={onChoose}
      />
      <VisuallyHidden role="status">{isChecking && 'Checking the file'}</VisuallyHidden>
      {error !== undefined && (
        <Notice isAnnounced title="This file cannot be imported">
          {error}
        </Notice>
      )}
    </section>
  );
}
