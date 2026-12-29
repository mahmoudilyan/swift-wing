# Build connectors in-house

Connections to other platforms, such as HubSpot and Calendly, are written in `packages/connections` and not run through a service such as Nango, Merge or Composio. Sign-in, encrypted tokens and refresh exist already, and self-hosters keep using their own keys. Nango and its SDK are under the Elastic License, which should not be bundled into an AGPL project, and its free self-hosted version has no webhooks.
