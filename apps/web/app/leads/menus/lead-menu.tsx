import type { Lead } from '@swift-wing/shared';
import { Icon, Menu } from '@swift-wing/ui';
import { nameLead } from '../describe-cell.ts';
import { useList } from '../list-context.tsx';
import { AnchoredMenu } from './anchored-menu.tsx';
import type { MenuSpot } from './anchored-menu.tsx';

type LeadMenuProps = { lead: Lead; spot: MenuSpot; onClose: () => void };

export function LeadMenu({ lead, spot, onClose }: LeadMenuProps) {
  const { ask, state } = useList();
  const { columns, isLive } = state.head;
  return (
    <AnchoredMenu label={`Actions for ${nameLead(lead, columns)}`} spot={spot} onClose={onClose}>
      <Menu.Item
        leftSection={<Icon name="limit" />}
        onClick={() => {
          ask({ kind: 'do-not-contact', leads: [lead] });
        }}
      >
        Don't contact
      </Menu.Item>
      <Menu.Item
        leftSection={<Icon name="trash" />}
        disabled={isLive}
        onClick={() => {
          ask({ kind: 'delete-leads', leads: [lead] });
        }}
      >
        Delete lead
      </Menu.Item>
    </AnchoredMenu>
  );
}
