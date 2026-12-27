import { columnNameSchema } from '@swift-wing/shared';
import { Button, Dialog, TextField } from '@swift-wing/ui';
import { useId, useState } from 'react';

type NameDialogProps = {
  title: string;
  label: string;
  name: string;
  findProblem?: (name: string) => string | undefined;
  onSave: (name: string) => Promise<string | null>;
  onClose: () => void;
};

const longestName = 200;

function checkName(name: string) {
  if (name.trim() === '') {
    return 'Enter a name.';
  }
  if (name.trim().length > longestName) {
    return 'Use 200 characters or fewer.';
  }
  return columnNameSchema.safeParse({ name }).success ? undefined : 'Enter another name.';
}

export function NameDialog({
  title,
  label,
  name: savedName,
  findProblem,
  onSave,
  onClose,
}: NameDialogProps) {
  const formId = useId();
  const [name, setName] = useState(savedName);
  const [problem, setProblem] = useState<string>();
  const [isBusy, setIsBusy] = useState(false);

  async function save() {
    const wanted = name.trim();
    const wrong = checkName(name) ?? findProblem?.(wanted);
    if (wrong !== undefined || wanted === savedName) {
      setProblem(wrong);
      if (wrong === undefined) {
        onClose();
      } else {
        document.getElementById(formId)?.querySelector('input')?.focus();
      }
      return;
    }
    setIsBusy(true);
    const refused = await onSave(wanted);
    if (refused === null) {
      onClose();
      return;
    }
    setProblem(refused);
    setIsBusy(false);
  }

  return (
    <Dialog
      isOpen
      width={480}
      title={title}
      isBusy={isBusy}
      onClose={onClose}
      actions={
        <>
          <Button disabled={isBusy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" isBusy={isBusy}>
            {isBusy ? 'Saving' : 'Save'}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <TextField
          label={label}
          value={name}
          autoComplete="off"
          onChange={(event) => {
            setName(event.currentTarget.value);
            setProblem(undefined);
          }}
          {...(problem === undefined ? {} : { error: problem })}
        />
      </form>
    </Dialog>
  );
}
