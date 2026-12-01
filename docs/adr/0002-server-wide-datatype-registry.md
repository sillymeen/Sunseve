# ADR 0002 — Server-wide datatype registry

## Status
accepted

## Context
Users want custom datatypes (`digits` = number + regex; `phone` = array-of-objects country prefixes + text) built from hardcoded generics.

## Decision
One global datatype registry on the server. Hardcoded generics plus user-defined custom datatypes. Any authenticated user can define custom datatypes visible to everyone on that instance. Events reference datatype IDs by version; no per-event custom datatypes.

## Consequences
- Custom datatypes are shared, not scoped to a user/workspace/event.
- Datatype definitions are immutable-versioned; events pin to a datatype version so changing a datatype doesn't retroactively alter existing event fields.
- Deleting a datatype in use is blocked while fields reference it.

## Alternatives considered
Per-event custom datatypes — rejected, fragments the type system and makes cross-event queries impossible.
