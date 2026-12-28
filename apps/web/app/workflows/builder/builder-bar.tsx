import {
  Button,
  CrumbLink,
  IconButton,
  Menu,
  PageBar,
  Switch,
  VisuallyHidden,
} from '@swift-wing/ui';
import { useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useBuilderPage } from './builder-context.ts';
import classes from './builder.module.css';

const longestName = 200;

export function WorkflowSwitch() {
  const { actions, name, workflowId } = useBuilderPage();
  const id = useId();
  const isNew = workflowId === null;
  return (
    <span title={isNew ? 'Save the workflow first' : undefined}>
      <Switch
        label={`${name} in use`}
        checked={actions.isOn}
        disabled={isNew}
        describedBy={isNew ? id : undefined}
        onChange={actions.turn}
      />
      {isNew && <VisuallyHidden id={id}>Save the workflow first</VisuallyHidden>}
    </span>
  );
}

function NameEditor({ onClose }: { onClose: () => void }) {
  const { actions, name, setNotice } = useBuilderPage();
  const [text, setText] = useState(name);
  const isDone = useRef(false);

  async function finish(isKept: boolean) {
    const next = text.trim();
    if (isDone.current) {
      return;
    }
    isDone.current = true;
    onClose();
    if (isKept && next !== '' && next !== name) {
      const problem = await actions.rename(next);
      if (problem !== null) {
        setNotice({ title: problem });
      }
    }
  }

  return (
    <input
      autoFocus
      aria-label="Workflow name"
      className={classes['nameEditor']}
      maxLength={longestName}
      value={text}
      onChange={({ currentTarget }) => {
        setText(currentTarget.value);
      }}
      onFocus={({ currentTarget }) => {
        currentTarget.select();
      }}
      onBlur={() => void finish(true)}
      onKeyDown={({ key }) => {
        if (key === 'Enter' || key === 'Escape') {
          void finish(key === 'Enter');
        }
      }}
    />
  );
}

function MoreItems({ canRename }: { canRename: boolean }) {
  const { ask } = useBuilderPage();
  return (
    <>
      {canRename && (
        <Menu.Item
          onClick={() => {
            ask({ kind: 'rename' });
          }}
        >
          Rename
        </Menu.Item>
      )}
      <Menu.Item
        onClick={() => {
          ask({ kind: 'delete' });
        }}
      >
        Delete workflow
      </Menu.Item>
    </>
  );
}

function MoreMenu({ size }: { size: 'small' | 'phone' }) {
  return (
    <Menu width={184} position="bottom-end">
      <Menu.Target>
        <IconButton icon="more" size={size} label="More actions" />
      </Menu.Target>
      <Menu.Dropdown>
        <MoreItems canRename={size === 'phone'} />
      </Menu.Dropdown>
    </Menu>
  );
}

export function BuilderButtons() {
  const { actions, ask, definition, draft, isNamed, open, workflowId } = useBuilderPage();
  const isReady = definition.start !== null && definition.steps.length > 0;
  const isNew = workflowId === null;
  return (
    <>
      {isNew && (
        <Button
          variant="quiet"
          onClick={() => {
            if (draft.isChanged || isNamed) {
              ask({ kind: 'discard' });
            } else {
              void actions.remove();
            }
          }}
        >
          Discard
        </Button>
      )}
      {!isNew && draft.isChanged && (
        <Button
          variant="quiet"
          onClick={() => {
            ask({ kind: 'discard' });
          }}
        >
          Discard changes
        </Button>
      )}
      <Button
        icon="play"
        disabled={!isReady}
        data-opens-test=""
        onClick={() => {
          open({ kind: 'test' });
        }}
      >
        Test with a lead
      </Button>
      <Button
        variant="primary"
        isBusy={actions.isSaving}
        disabled={!isReady || (!isNew && !draft.isChanged)}
        onClick={() => void actions.save()}
      >
        {actions.isSaving ? 'Saving' : 'Save workflow'}
      </Button>
    </>
  );
}

export function BuilderBar() {
  const { name, workflowId } = useBuilderPage();
  const [isNaming, setIsNaming] = useState(false);
  const isSaved = workflowId !== null;
  return (
    <PageBar
      title={name}
      parent={
        <CrumbLink component={Link} to="/workflows">
          Workflows
        </CrumbLink>
      }
      onPressTitle={() => {
        setIsNaming(true);
      }}
      titleEditor={
        isNaming ? (
          <NameEditor
            onClose={() => {
              setIsNaming(false);
            }}
          />
        ) : undefined
      }
      titleEnd={
        <span className={classes['wideOnly']}>
          <WorkflowSwitch />
        </span>
      }
      phoneAction={isSaved ? <MoreMenu size="phone" /> : undefined}
      actions={
        <>
          {isSaved && <MoreMenu size="small" />}
          <BuilderButtons />
        </>
      }
    />
  );
}
