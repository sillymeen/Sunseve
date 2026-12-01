# ADR 0001 — Single Event entity with parentId hierarchy

## Status
accepted

## Context
The system needs events that can be both "real things" (`work`) and "actual events" (`meeting`), arranged in a hierarchy (`work → meetings → 2026-12-01`).

## Decision
One `Event` entity only. Every node is an Event record distinguished by `type`, linked by `parentId` (root events have `parentId = null`). An event may both have children and carry its own data fields.

## Consequences
- Simple, uniform model — no separate tables per event kind.
- Recursion depth unbounded; application must enforce sane limits if needed.
- Querying subtrees requires recursive CTE or closure table; v1 uses recursive fetch.

## Alternatives considered
Separate tables per event kind — rejected, adds schema complexity and breaks uniform dynamic fields.
