# ADR 0004 — Independent fields per event, no inheritance

## Status
accepted

## Context
Events form a hierarchy; question is whether child events inherit field datatypes/constraints from parents.

## Decision
Each event declares its own fields independently. No inheritance of datatypes or constraints from parent events. Parent and child may define same field name without conflict.

## Consequences
- Changing a parent's field does not affect children.
- No conflict resolution needed for field names across a branch.
- Client must fetch each event's own field definitions to render.

## Alternatives considered
Field inheritance down the tree — rejected, creates implicit coupling and surprise when editing a parent affects children.
