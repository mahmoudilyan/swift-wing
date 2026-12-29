import { channelOptionsSchema } from '@swift-wing/shared';
import { SelectField } from '@swift-wing/ui';
import { useState } from 'react';
import { useRemote } from '../workflows/panels/use-remote.ts';
import type { SignalForm } from './use-signal-form.ts';

export function ChannelField({ form: { change, draft, errors } }: { form: SignalForm }) {
  const { channel } = draft;
  const [search, setSearch] = useState('');
  const label = channel === null ? '' : `#${channel.name}`;
  const wanted = search === label ? '' : search.replace(/^#/u, '');
  const { hasFailed, value: channels = [] } = useRemote(
    `/workflows/options/slack-channels?${new URLSearchParams({ search: wanted }).toString()}`,
    channelOptionsSchema,
  );
  const isListed = channels.some(({ id }) => id === channel?.id);
  const shown = channel === null || isListed ? channels : [channel, ...channels];
  return (
    <SelectField
      label="Slack channel"
      isLabelHidden
      placeholder="Choose a channel"
      options={shown.map(({ id, name }) => ({ value: id, label: `#${name}` }))}
      value={channel?.id ?? null}
      error={hasFailed ? 'Slack did not send its channels. Try again.' : errors.post_to_slack}
      onSearch={setSearch}
      onChange={(channelId) => {
        change({ channel: shown.find(({ id }) => id === channelId) ?? channel });
      }}
    />
  );
}
