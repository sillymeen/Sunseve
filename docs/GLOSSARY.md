# Glossary

## Event
A single entity. Every node in the hierarchy — `work`, `meetings`, `2026-12-01` — is an Event record. Distinguished by a `type` field; linked by `parentId` (root events have `parentId = null`). An event may be both a parent (has children) and carry its own data fields.

## Datatype registry
Server-wide registry of datatypes. Hardcoded generics (number, text, datetime, image, markdown, file, array-of-objects, coordinates, interval, boolean) plus user-defined custom datatypes built from generics (e.g. `digits` = number + regex; `phone` = array-of-objects country prefixes + text). Events reference datatype IDs; no per-event custom datatypes.

## Field constraint
A datatype defines default constraints (min, max, regex, required, not-null, default value, selection mode). Each event field instance may override constraints per-use.

## Array of objects
A field value that is a list of objects (e.g. attendees: `[{userId: 73736}, {userId: 74532}]`). Validated references (foreign-key style); optional loose mode for external IDs.

## Layout
Per-event display arrangement: grouping slot (header / body / footer) plus grid position (x, y). Header pinned top, body main scroll area, footer pinned bottom (fixed semantics). Every viewer sees the same event layout.

## Event lifecycle
States: active, archived, soft-deleted (recoverable). Deleting a parent cascades soft-delete to its whole subtree; hard-delete purge is admin-only.

## Datatype versioning
Datatype definitions are immutable-versioned; events pin to a datatype version. Changing a datatype creates a new version, leaving existing event fields unaffected. Deleting a datatype in use is blocked while fields reference it.

## Offline-first
v1 clients are strictly online-first thin clients; offline-first is a separate v2 decision.

## API
REST + OpenAPI; clients generated from the spec.
