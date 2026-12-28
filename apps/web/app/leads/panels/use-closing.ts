import { useNavigate } from 'react-router';
import { useList } from '../list-context.tsx';

export function useClosing() {
  const { addressOf } = useList();
  const navigate = useNavigate();
  return () => void navigate(addressOf(''), { preventScrollReset: true });
}
