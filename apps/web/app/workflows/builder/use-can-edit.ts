import { useMedia } from '../../use-media.ts';

export function useCanEdit() {
  const isFine = useMedia('(pointer: fine)');
  const isPhone = useMedia('(max-width: 47.99em)');
  return isFine || !isPhone;
}
