import { CrumbLink, Page, PageBar } from '@swift-wing/ui';
import { Link } from 'react-router';
import { RuleList } from '../../ads/rule-list.tsx';

export function meta() {
  return [{ title: 'Why these rules? | Swiftwing' }];
}

export default function AudienceRules() {
  return (
    <Page>
      <PageBar
        title="Why these rules?"
        parent={
          <CrumbLink component={Link} to="/ads">
            Ad audiences
          </CrumbLink>
        }
      />
      <RuleList />
    </Page>
  );
}
