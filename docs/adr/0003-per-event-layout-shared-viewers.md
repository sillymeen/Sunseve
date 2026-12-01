# ADR 0003 — Per-event layout shared by all viewers

## Status
accepted

## Context
Events need flexible display: grouping slot (header/body/footer) plus grid position (x,y).

## Decision
Layout is per event, shared by all viewers. One arrangement per event: grouping slot + x,y grid position. Header pinned top, body main scroll area, footer pinned bottom (fixed semantics).

## Consequences
- All users see the same arrangement of a given event.
- No per-user view layouts in v1.

## Alternatives considered
Per-user layout — rejected for v1; adds sync complexity and diverges from "one canonical arrangement" mental model.
