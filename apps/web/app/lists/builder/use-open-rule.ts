import { useLocation, useNavigate, useSearchParams } from 'react-router';

const openedHere = 'opened-here';

export function useOpenRule() {
  const navigate = useNavigate();
  const [parameters] = useSearchParams();
  const location = useLocation();
  const { pathname } = location;
  const state: unknown = location.state;

  function goTo(change: (parameters: URLSearchParams) => void, isNew: boolean) {
    const changed = new URLSearchParams(parameters);
    change(changed);
    void navigate(
      { pathname, search: changed.toString() },
      {
        defaultShouldRevalidate: false,
        preventScrollReset: true,
        replace: !isNew,
        state: isNew ? openedHere : null,
      },
    );
  }

  return {
    ruleId: parameters.get('rule'),
    open: (ruleId: string) => {
      goTo((changed) => {
        changed.set('rule', ruleId);
      }, true);
    },
    close: () => {
      if (state === openedHere) {
        void navigate(-1);
        return;
      }
      goTo((changed) => {
        changed.delete('rule');
      }, false);
    },
  };
}
