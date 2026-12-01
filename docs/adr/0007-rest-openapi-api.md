# ADR 0007 — REST + OpenAPI API

## Status
accepted

## Context
Self-hosted service consumed by desktop/mobile clients; need an API style.

## Decision
REST API with OpenAPI spec; clients generated from the spec.

## Consequences
- Straightforward tooling and client generation.
- No real-time subscriptions in v1; polling acceptable.

## Alternatives considered
GraphQL / tRPC — rejected for v1; REST matches the self-hosted, simple-deployment goal.
