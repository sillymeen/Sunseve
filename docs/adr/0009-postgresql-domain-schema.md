# ADR 0009 — PostgreSQL binding for dynamic event data

## Status
accepted

## Context
Sunseve needs one hierarchical Event entity with independently declared dynamic fields, immutable datatype versions, flexible arrays/objects, validated entity references, and a shared per-event layout. No backend stack or database schema existed.

A per-field SQL column would require schema changes for user-created fields. Pure EAV with one SQL table per primitive would make recursive objects and custom types cumbersome. A closure table would optimize some subtree reads but adds write maintenance before query volume justifies it.

## Decision
Use a relational contract plus JSON value store:

- `events` stores identity, hierarchy, ownership, visibility, lifecycle, timestamps, and no dynamic columns.
- `datatype_families` and `datatype_versions` store server-wide datatype definitions. Versions are append-only and fields pin to a version row.
- `event_fields` stores each event's field contract, pinned datatype version, overrides, and ordering. Fields do not inherit from parents.
- `event_field_values.value` stores the current validated scalar, array, object, or reference value as JSONB. Absence is represented by no value row; JSON null is an explicit value.
- `event_layouts` and `event_layout_items` store one canonical shared layout and field placements per event.
- `event_reference_index` duplicates validated references embedded in JSON only for lookup and write-time integrity bookkeeping. The JSON value remains authoritative.
- Strict references are validated by the service in the write transaction, not by a foreign key on embedded IDs. This preserves historical/orphaned values when a referenced user or event is retired or removed. Loose external references are supported by datatype policy.
- Subtree fetch and subtree soft-delete use recursive CTEs. No closure table in v1.
- Binary values store opaque asset IDs and metadata; local disk versus S3-compatible object storage remains a later deployment decision.

The standalone DDL includes a minimal `users` table so it can be loaded in isolation. Deployments with an existing auth system may map the user foreign keys to that system's stable user table.

## Consequences

Positive:

- User-created fields and nested values require no database migrations.
- Existing values remain governed by their pinned datatype version.
- Relational indexes support hierarchy, ownership, field lookup, and reference lookup.
- JSONB preserves arrays/objects and keeps API representation natural.

Costs:

- Generic JSON validation remains service responsibility; database checks cover only relational and basic structural invariants.
- Arbitrary range queries and ordering on dynamic values need explicit service logic or promoted indexes.
- Reference index rows duplicate information and must be rebuilt atomically with values.
- Recursive CTE cost grows with subtree size; API depth and result limits are required.

## Rejected alternatives

- One `ALTER TABLE` column per event field — incompatible with dynamic per-event fields and immutable historical contracts.
- Pure typed EAV tables — stronger primitive SQL typing but poor fit for recursive objects, custom schemas, and flexible arrays in v1.
- Closure table for hierarchy — useful if subtree reads become dominant, but adds write complexity before measured need.
