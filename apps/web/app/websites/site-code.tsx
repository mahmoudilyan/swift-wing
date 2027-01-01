import { writeSiteTag } from '@swift-wing/shared';
import type { ScriptPlace } from '@swift-wing/shared';
import { CodeBlock } from '@swift-wing/ui';

export function SiteCode({ place }: { place: ScriptPlace | null }) {
  return (
    <CodeBlock
      label="Code for your website"
      code={place === null ? null : writeSiteTag(place)}
      waitingText="The code shows up here once you have named your website."
    />
  );
}
