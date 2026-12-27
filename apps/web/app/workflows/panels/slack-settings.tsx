import { channelOptionsSchema } from '@swift-wing/shared';
import type { WorkflowStep } from '@swift-wing/shared';
import { Button, Menu, PanelSection, TextArea } from '@swift-wing/ui';
import { useRef, useState } from 'react';
import { useBuilderPage } from '../builder/builder-context.ts';
import {
  listMessageFields,
  showMessage,
  storeMessage,
  writeSlot,
} from '../builder/message-fields.ts';
import { ChoiceField, Field, Fields, PanelText } from './fields.tsx';
import classes from './panel.module.css';
import { useRemote } from './use-remote.ts';

type SlackStep = Extract<WorkflowStep, { type: 'post_to_slack' }>;

const longestMessage = 2000;

function ChannelField({ step }: { step: SlackStep }) {
  const { edits, options, problems } = useBuilderPage();
  const [search, setSearch] = useState('');
  const { channel } = step;
  const isConnected = options.accounts.slack.state === 'connected';
  const label = channel === null ? '' : `#${channel.name}`;
  const wanted = search === label ? '' : search.replace(/^#/u, '');
  const query = new URLSearchParams({ search: wanted }).toString();
  const { value: channels = [] } = useRemote(
    isConnected ? `/workflows/options/slack-channels?${query}` : null,
    channelOptionsSchema,
  );
  const isListed = channels.some(({ id }) => id === channel?.id);
  const shown = channel === null || isListed ? channels : [channel, ...channels];
  return (
    <Field name="channel">
      <ChoiceField
        label="Channel"
        placeholder="Choose a channel"
        disabled={!isConnected}
        options={shown.map(({ id, name }) => ({ value: id, label: `#${name}` }))}
        value={channel?.id ?? null}
        error={problems.errorOf(step.id, 'channel')}
        note="Private channels are listed once the Swiftwing app was invited to them."
        onSearch={setSearch}
        onChange={(channelId) => {
          const chosen = shown.find(({ id }) => id === channelId) ?? channel;
          edits.changeStep({ ...step, channel: chosen });
        }}
      />
    </Field>
  );
}

function MessageField({ step }: { step: SlackStep }) {
  const { edits, problems, startList } = useBuilderPage();
  const area = useRef<HTMLTextAreaElement>(null);
  const fields = listMessageFields(startList);
  const text = showMessage(step.message, fields);

  function write(next: string) {
    const message = storeMessage(next, fields);
    if (message.length <= longestMessage) {
      edits.changeStep({ ...step, message });
    }
  }

  function insert(label: string) {
    const slot = writeSlot(label);
    const start = area.current?.selectionStart ?? text.length;
    const end = area.current?.selectionEnd ?? start;
    write(`${text.slice(0, start)}${slot}${text.slice(end)}`);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(start + slot.length, start + slot.length);
    });
  }

  return (
    <Field name="message">
      <Fields>
        <TextArea
          ref={area}
          label="Message"
          placeholder="Write a message"
          maxLength={longestMessage}
          value={text}
          error={problems.errorOf(step.id, 'message')}
          onChange={({ currentTarget }) => {
            write(currentTarget.value);
          }}
        />
        <div className={classes['stepButtons']}>
          <Menu width={240} position="bottom-start" returnFocus={false}>
            <Menu.Target>
              <Button variant="quiet" hasMenu>
                Insert a field
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              {fields.map(({ key, label }) => (
                <Menu.Item
                  key={key}
                  onClick={() => {
                    insert(label);
                  }}
                >
                  {label}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        </div>
      </Fields>
    </Field>
  );
}

export function SlackSettings({ step }: { step: SlackStep }) {
  const { edits } = useBuilderPage();
  return (
    <PanelSection>
      <Fields>
        <ChannelField step={step} />
        <ChoiceField
          label="Post"
          options={[
            { value: 'group', label: 'One message for a group of leads' },
            { value: 'lead', label: 'One message for each lead' },
          ]}
          value={step.each}
          onChange={(each) => {
            edits.changeStep({ ...step, each: each === 'lead' ? 'lead' : 'group' });
          }}
        />
        <MessageField step={step} />
        {step.each === 'group' && (
          <PanelText>
            Leads are gathered for 5 minutes, up to an hour, then posted together. They wait here
            until then. The message is followed by up to 20 of them, and a link to this workflow.
          </PanelText>
        )}
      </Fields>
    </PanelSection>
  );
}
