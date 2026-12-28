import { PhoneTab } from '@swift-wing/ui';
import { Link, useLocation } from 'react-router';
import classes from './phone-tabs.module.css';
import { isAtPlace, mainPlaces } from './places.ts';

export function PhoneTabs() {
  const { pathname } = useLocation();
  const isAtMore = isAtPlace(pathname, '/more') || isAtPlace(pathname, '/settings');
  return (
    <nav aria-label="Main" className={classes['root']}>
      {mainPlaces.map(({ tabName, icon, to }) => (
        <PhoneTab key={to} component={Link} to={to} icon={icon} isCurrent={isAtPlace(pathname, to)}>
          {tabName}
        </PhoneTab>
      ))}
      <PhoneTab component={Link} to="/more" icon="menu" isCurrent={isAtMore}>
        More
      </PhoneTab>
    </nav>
  );
}
