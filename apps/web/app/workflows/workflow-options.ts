import {
  channelOptionsSchema,
  handWorkflowsSchema,
  leadOptionsSchema,
  propertyOptionsSchema,
  workflowOptionsSchema,
} from '@swift-wing/shared';

export const workflowOptionKinds = [
  { name: 'all', path: '/workflow-options', schema: workflowOptionsSchema },
  { name: 'by-hand', path: '/workflow-options/by-hand', schema: handWorkflowsSchema },
  { name: 'leads', path: '/workflow-options/leads', schema: leadOptionsSchema },
  {
    name: 'slack-channels',
    path: '/workflow-options/slack-channels',
    schema: channelOptionsSchema,
  },
  {
    name: 'hubspot-properties',
    path: '/workflow-options/hubspot-properties',
    schema: propertyOptionsSchema,
  },
] as const;
