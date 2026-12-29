# Host on one Hetzner server

The hosted service runs on one Hetzner server with Docker Compose: the web app, the API, the worker, Postgres 18 and Temporal. We chose it over Railway with Temporal Cloud, which costs about twice as much a month but needs no upkeep, because the price stays fixed as the use of Temporal grows and self-hosters can use the same setup.

## Consequences

- One server is a single point of failure. A copy of every backup has to leave the server, and restoring one has to be tested.
- We upgrade Postgres and Temporal ourselves.
- Hetzner blocks outgoing mail on ports 25 and 465, so mail is sent on port 587.
- Leads are stored in Europe. A stricter Saudi storage rule could force a move, so the setup uses only containers and standard Postgres.
