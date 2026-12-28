import { Menu } from '@swift-wing/ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

type MenuLinkProps = {
  to: string;
  children: ReactNode;
  isDanger?: boolean;
  isDisabled?: boolean;
};

export function MenuLink({ to, children, isDanger = false, isDisabled = false }: MenuLinkProps) {
  if (isDisabled) {
    return <Menu.Item disabled>{children}</Menu.Item>;
  }
  return (
    <Menu.Item
      component={Link}
      to={to}
      preventScrollReset
      {...(isDanger ? { 'data-danger': '' } : {})}
    >
      {children}
    </Menu.Item>
  );
}
