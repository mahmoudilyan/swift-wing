# Swiftwing

Swiftwing keeps lists of leads, finds their missing details, and starts actions when something happens at a company.

## Language

### Who runs it

**Hosted service**:
The Swiftwing that the owner runs for paying customers. It is the first place Swiftwing has to work.
_Avoid_: Cloud, SaaS version

**Self-hosted**:
A Swiftwing that somebody else installs and runs with their own accounts at other platforms.
_Avoid_: On-premise, community edition

### Signals

**Hiring signal**:
A company in a watched list publishes a job post that matches the titles or words of the signal.
_Avoid_: Job change, which is about a person

**Funding signal**:
A company in a watched list announces that it raised money, in any round or from a set amount up.
_Avoid_: Investment, deal

**Meeting signal**:
Somebody books or cancels a meeting in the Calendly account of the workspace.
_Avoid_: Appointment, event

**Customer in HubSpot**:
A person or a company with the lifecycle stage Customer in the connected HubSpot. A person counts through their company as well.
_Avoid_: Client, closed deal

### Paying

**Credit**:
What customers pay with. A signal costs credits only when it arrives, never for watching: 0.1 for a job post and 1 for a funding round. Signals from an account the workspace connected itself cost none.
_Avoid_: Token, point, data cost
