import { Brand, NavItem } from '@swift-wing/ui';
import { Link, useLocation } from 'react-router';
import { AccountMenu, useAccountName } from './account-menu.tsx';
import { CreditsLeft } from './credits-left.tsx';
import { isAtPlace, mainPlaces } from './places.ts';
import classes from './side-nav.module.css';

export function SideNav() {
  const { pathname } = useLocation();
  const accountName = useAccountName();
  return (
    <nav aria-label="Main" className={classes['root']}>
      <div>
        <div className={classes['brand']}>
          <Link to="/lists" aria-label="Swiftwing, your lists">
            <Brand look="ink" />
          </Link>
        </div>
        <div className={classes['places']}>
          {mainPlaces.map(({ name, icon, to }) => (
            <NavItem
              key={to}
              component={Link}
              to={to}
              icon={icon}
              isCurrent={isAtPlace(pathname, to)}
            >
              {name}
            </NavItem>
          ))}
        </div>
      </div>
      <div className={classes['places']}>
        <CreditsLeft />
        <NavItem
          component={Link}
          to="/settings"
          icon="settings"
          isCurrent={isAtPlace(pathname, '/settings')}
        >
          Settings
        </NavItem>
        <AccountMenu position="top-start">
          <NavItem component="button" icon="account">
            {accountName}
          </NavItem>
        </AccountMenu>
      </div>
    </nav>
  );
}
