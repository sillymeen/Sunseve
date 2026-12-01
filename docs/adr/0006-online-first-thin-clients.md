# ADR 0006 — Online-first thin clients (v1)

## Status
accepted

## Context
Self-hosted service with desktop/mobile clients; offline capability desired long-term.

## Decision
v1 clients are strictly online-first thin clients: service must be reachable to use. No local cache or sync. Offline-first is a separate v2 decision.

## Consequences
- Simplest sync model (none).
- Offline support deferred entirely to v2.

## Alternatives considered
Offline-first with local DB + sync — rejected for v1; conflict resolution and sync complexity out of scope.
