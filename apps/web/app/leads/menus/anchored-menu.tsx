import { Menu } from '@swift-wing/ui';
import { useState } from 'react';
import type { ReactNode } from 'react';

export type MenuSpot = HTMLElement | { left: number; top: number; opener: Element | null };

type AnchoredMenuProps = {
  label: string;
  spot: MenuSpot;
  children: ReactNode;
  onClose: () => void;
};

function readFrame(spot: MenuSpot) {
  if (spot instanceof HTMLElement) {
    const { height, left, top, width } = spot.getBoundingClientRect();
    return { height, left, top, width };
  }
  return { height: 0, width: 0, left: spot.left, top: spot.top };
}

function findOpener(spot: MenuSpot) {
  return spot instanceof HTMLElement ? spot : spot.opener;
}

export function AnchoredMenu({ label, spot, children, onClose }: AnchoredMenuProps) {
  const [frame] = useState(() => readFrame(spot));
  return (
    <Menu
      opened
      returnFocus={false}
      width={208}
      onClose={() => {
        const opener = findOpener(spot);
        if (opener instanceof HTMLElement) {
          opener.focus({ preventScroll: true });
        }
        onClose();
      }}
    >
      <Menu.Target>
        <span aria-hidden="true" style={{ position: 'fixed', zIndex: 20, ...frame }} />
      </Menu.Target>
      <Menu.Dropdown aria-label={label} aria-labelledby={undefined}>
        {children}
      </Menu.Dropdown>
    </Menu>
  );
}
