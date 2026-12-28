import { useNavigation } from 'react-router';
import classes from './loading-line.module.css';

export function LoadingLine() {
  const { state } = useNavigation();
  return state === 'loading' ? (
    <div role="progressbar" aria-label="Loading page" className={classes['root']} />
  ) : null;
}
