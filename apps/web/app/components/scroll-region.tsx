import { Box } from '@mantine/core';
import type { ReactNode } from 'react';

type ScrollRegionProps = {
  children: ReactNode;
  label: string;
};

export function ScrollRegion({ children, label }: ScrollRegionProps) {
  return (
    <Box role="region" aria-label={label} tabIndex={0} style={{ overflowX: 'auto' }}>
      {children}
    </Box>
  );
}
