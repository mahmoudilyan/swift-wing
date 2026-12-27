import { Checkbox } from './checkbox.tsx';
import type { CheckboxProps } from './checkbox.tsx';
import { flag } from './flag.ts';
import type { LogoName } from './logo-shapes.tsx';
import { Logo } from './logo.tsx';
import type { Optional } from './optional.ts';
import { SelectField } from './select-field.tsx';
import type { SelectFieldProps } from './select-field.tsx';
import { Switch } from './switch.tsx';
import type { SwitchProps } from './switch.tsx';
import { TableCell } from './table-cell.tsx';
import type { TableCellProps } from './table-cell.tsx';
import classes from './table-cells.module.css';

type CellProps = Omit<TableCellProps, 'align' | 'children' | 'look' | 'onChange'>;

export type LogoCellProps = CellProps & { logo: LogoName; name: string };

export function LogoCell({ logo, name, ...rest }: LogoCellProps) {
  return (
    <TableCell title={name} {...rest}>
      <span className={classes['logo']}>
        <Logo name={logo} size={14} />
        <span className={classes['logoName']}>{name}</span>
      </span>
    </TableCell>
  );
}

export type SwitchCellProps = SwitchProps;

export function SwitchCell(props: SwitchCellProps) {
  return (
    <TableCell className={classes['switchCell']}>
      <Switch {...props} />
    </TableCell>
  );
}

export type ChoiceCellProps = Omit<SelectFieldProps, 'isLabelHidden' | 'look' | 'note'>;

export function ChoiceCell(props: ChoiceCellProps) {
  return (
    <TableCell className={classes['choiceCell']}>
      <SelectField {...props} look="cell" isLabelHidden />
    </TableCell>
  );
}

export type NumberCellProps = CellProps & {
  number: number;
  label: string;
  isSelected: boolean;
  onSelect: (isSelected: boolean) => void;
} & Optional<{ disabled: boolean; checkboxTabIndex: number }>;

export function NumberCell({
  number,
  label,
  isSelected,
  onSelect,
  disabled,
  checkboxTabIndex,
  ...rest
}: NumberCellProps) {
  return (
    <TableCell {...rest} look="number">
      <span className={classes['number']} data-selected={flag(isSelected)}>
        <span className={classes['digits']}>{number}</span>
        <span className={classes['box']}>
          <Checkbox
            label={label}
            isLabelHidden
            checked={isSelected}
            onChange={onSelect}
            disabled={disabled}
            tabIndex={checkboxTabIndex}
          />
        </span>
      </span>
    </TableCell>
  );
}

export type SelectAllHeaderProps = Pick<
  CheckboxProps,
  'checked' | 'disabled' | 'isMixed' | 'label' | 'onChange' | 'tabIndex'
>;

export function SelectAllHeader(props: SelectAllHeaderProps) {
  return (
    <td className={classes['selectAll']}>
      <span
        className={classes['selectAllBox']}
        data-selected={flag(props.checked || props.isMixed)}
      >
        <Checkbox {...props} isLabelHidden />
      </span>
    </td>
  );
}
