import { maximumFileSize } from '@swift-wing/shared';
import type { AgreementPart, ImportCheck, ImportColumn } from '@swift-wing/shared';
import { useState } from 'react';
import { useFetcher } from 'react-router';
import { startChoices } from './choose-columns.ts';
import type { ImportChoices, ImportList } from './choose-columns.ts';
import { ColumnsStep } from './columns-step.tsx';
import { FileStep } from './file-step.tsx';
import type { checkFile, importFile } from './send-import.server.ts';

type Checked = { file: File; check: ImportCheck; choices: ImportChoices; requestId: string };

function findFileProblem(files: readonly File[]) {
  if (files.length !== 1) {
    return 'Drop one file at a time.';
  }
  return (files[0]?.size ?? 0) > maximumFileSize
    ? 'The file is larger than 25 MB. Split it into smaller files.'
    : undefined;
}

function useFileCheck(action: string) {
  const checker = useFetcher<typeof checkFile>();
  const [file, setFile] = useState<File | null>(null);
  const [seen, setSeen] = useState(checker.data);
  const [problem, setProblem] = useState<string>();
  const [checked, setChecked] = useState<Checked | null>(null);
  const [step, setStep] = useState<'columns' | 'file'>('file');
  const isChecking = checker.state !== 'idle';

  if (!isChecking && checker.data !== seen && file !== null) {
    setSeen(checker.data);
    setProblem(checker.data?.error);
    const check = checker.data?.value;
    if (check !== undefined) {
      const requestId = crypto.randomUUID();
      setChecked({ file, check, choices: startChoices(file.name, check), requestId });
      setStep('columns');
    }
  }

  function choose(files: readonly File[]) {
    const [chosen] = files;
    const found = findFileProblem(files);
    setProblem(found);
    setChecked(null);
    if (chosen === undefined || found !== undefined) {
      return;
    }
    setFile(chosen);
    const body = new FormData();
    body.set('file', chosen);
    void checker.submit(body, {
      action: `${action}?step=check`,
      encType: 'multipart/form-data',
      flushSync: true,
      method: 'post',
    });
  }

  return {
    checked,
    checkingFile: isChecking ? file : null,
    choose,
    problem,
    setChecked,
    setStep,
    step,
  };
}

type ImportDialogProps = { action: string; list: ImportList | null; onClose: () => void };

export function ImportDialog({ action, list, onClose }: ImportDialogProps) {
  const { checked, checkingFile, choose, problem, setChecked, setStep, step } =
    useFileCheck(action);
  const importer = useFetcher<typeof importFile>();
  const [clearedError, setClearedError] = useState(importer.data);

  if (step === 'file' || checked === null) {
    return (
      <FileStep
        key="file"
        checkedFile={checked?.file ?? null}
        checkingFile={checkingFile}
        listName={list?.name ?? null}
        problem={problem}
        onChoose={choose}
        onClose={onClose}
        onContinue={() => {
          setStep('columns');
        }}
      />
    );
  }

  const { check, choices, file, requestId } = checked;
  function start(columns: readonly ImportColumn[], agreement: AgreementPart | undefined) {
    const body = new FormData();
    body.set('requestId', requestId);
    if (list === null) {
      body.set('name', choices.name);
    } else {
      body.set('listId', list.id);
    }
    body.set('columns', JSON.stringify(columns));
    if (agreement !== undefined) {
      body.set('agreement', JSON.stringify(agreement));
    }
    body.set('file', file);
    void importer.submit(body, {
      action: `${action}?step=import`,
      encType: 'multipart/form-data',
      method: 'post',
    });
  }

  return (
    <ColumnsStep
      key="columns"
      check={check}
      choices={choices}
      error={importer.data === clearedError ? undefined : importer.data?.error}
      fileName={file.name}
      isImporting={importer.state !== 'idle'}
      list={list}
      onBack={() => {
        setClearedError(importer.data);
        setStep('file');
      }}
      onChange={(changed) => {
        setChecked({ ...checked, choices: changed });
      }}
      onClose={onClose}
      onImport={start}
    />
  );
}
