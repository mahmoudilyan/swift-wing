import { useFinePointer } from '../../use-fine-pointer.ts';
import { useIsPhone } from '../../use-is-phone.ts';

export function useCanEdit() {
  const isFine = useFinePointer();
  const isPhone = useIsPhone();
  return isFine || !isPhone;
}
