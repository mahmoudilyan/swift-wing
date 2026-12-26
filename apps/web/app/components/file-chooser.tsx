import { Alert, FileInput, Loader, Stack, Title, VisuallyHidden } from '@mantine/core';

type FileChooserProps = {
  error: string | undefined;
  file: File | null;
  isChecking: boolean;
  onChoose: (file: File | null) => void;
};

export function FileChooser({ error, file, isChecking, onChoose }: FileChooserProps) {
  return (
    <Stack component="section" aria-labelledby="import-title">
      <Title order={2} id="import-title">
        Import a CSV file
      </Title>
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
        rightSection={isChecking ? <Loader size="xs" aria-hidden /> : undefined}
        value={file}
        onChange={onChoose}
      />
      <VisuallyHidden role="status">{isChecking && 'Checking the file'}</VisuallyHidden>
      {error !== undefined && (
        <Alert role="alert" color="red" title="This file cannot be imported">
          {error}
        </Alert>
      )}
    </Stack>
  );
}
