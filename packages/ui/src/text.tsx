import type { ReactNode } from 'react';
import { flag } from './flag.ts';
import type { Optional } from './optional.ts';
import classes from './text.module.css';

export type TextLook =
  | 'hero-title'
  | 'section-title'
  | 'item-title'
  | 'lead'
  | 'body'
  | 'label'
  | 'cell'
  | 'control-label'
  | 'dense-cell'
  | 'dense-note';

export type TextProps = { look: TextLook; children: ReactNode } & Optional<{
  as: 'p' | 'span' | 'h1' | 'h2' | 'h3' | 'dt' | 'dd';
  tone: 'ink' | 'soft' | 'failed';
  weight: 'medium' | 'semibold';
  isTruncated: boolean;
  id: string;
}>;

export function Text({
  look,
  as: Root = 'span',
  tone,
  weight,
  isTruncated,
  id,
  children,
}: TextProps) {
  return (
    <Root
      id={id}
      className={classes['root']}
      data-look={look}
      data-tone={tone}
      data-weight={weight}
      data-truncated={flag(isTruncated)}
    >
      {children}
    </Root>
  );
}
