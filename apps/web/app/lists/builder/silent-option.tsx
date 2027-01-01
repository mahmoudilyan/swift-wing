import { Combobox } from '@mantine/core';
import classes from './rule-values.module.css';

export function SilentOption({ children }: { children: string }) {
  return (
    <Combobox.Option disabled value="" className={classes['silence']}>
      {children}
    </Combobox.Option>
  );
}
