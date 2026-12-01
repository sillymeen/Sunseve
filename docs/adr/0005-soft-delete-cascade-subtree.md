# ADR 0005 — Soft-delete with cascade to subtree

## Status
accepted

## Context
Event lifecycle needs deletion semantics that preserve data safety.

## Decision
Events have states: active, archived, soft-deleted (recoverable). Deleting a parent cascades soft-delete to its whole subtree; no re-parenting of children. Hard-delete purge is admin-only.

## Consequences
- Deleted events recoverable until hard purge.
- Orphaned references (e.g. attendee userId whose user was deleted) are kept, not nulled or cascaded.
- Queries must filter out soft-deleted events by default.

## Alternatives considered
Cascade hard-delete subtree — rejected, destructive and non-recoverable.
Re-parent children on parent delete — rejected, silently moves data.
