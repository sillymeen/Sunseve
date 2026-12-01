# ADR 0008 — Multi-user auth, users own events

## Status
accepted

## Context
Self-hosted instance; attendees reference `userId` values.

## Decision
Multi-user server. Users own events they create. Attendee references are validated foreign keys into the auth-system users table. `private`/`public` event types control visibility; access policy for others deferred to later.

## Consequences
- User management required on the server.
- Cross-user visibility controlled by event privacy type.

## Alternatives considered
Single-user instance — rejected; userId references and attendees imply multi-user from the start.
