# Sunseve logical domain schema

Status: reference design. Vendor-neutral; PostgreSQL binding lives in `docs/ddl/postgres-schema.sql`.

## Scope

Sunseve is a self-hosted, multi-user service. An Event is the only user-content entity. Events form a parent/child hierarchy and carry independently declared, dynamically typed fields. Clients are online-first in v1.

This document defines domain meaning, invariants, value shapes, and transaction rules. It does not prescribe API paths, ORM models, or blob-storage technology.

## Entities

### User
Authentication-owned identity used as event owner and entity-reference target.

Attributes:

- `id`: globally unique identifier.
- `email`, display name, and authentication metadata: owned by the authentication subsystem.
- `createdAt`.
- Optional account-retired marker. Retiring a user does not rewrite historical event values or reference values.

The schema may expose a minimal `users` integration table for a standalone installation. A production deployment may replace it with an existing auth schema while preserving identifier and deletion semantics.

### Event

One event represents every node: `work`, `meetings`, `2026-12-01`, `meeting`, or an agenda item. `typeKey` identifies the semantic kind; it is not visibility.

Attributes:

- `id`.
- `parentId`: nullable self-reference. `null` means root. An event may have both a parent and children.
- `typeKey`: non-empty event-kind key.
- `ownerId`: creating/owning user.
- `visibility`: `private` or `public`. v1 policy meaning is stored separately from event kind; richer access rules are deferred.
- `state`: `active`, `archived`, or `soft_deleted`.
- `deletedAt`, `deletedBy`: populated for soft deletion.
- `createdAt`, `updatedAt`.

Rules:

- Parent and child fields do not inherit from each other.
- Parent and child may use the same field name.
- Parent deletion is an explicit recursive soft-delete operation. It does not re-parent children.
- Default reads exclude `soft_deleted`; recovery restores state explicitly.
- Hard purge is an administrative operation and is outside ordinary event writes.

### Datatype

A server-wide named datatype family. Generic families are system-defined; custom families are user-defined and visible to all users on that server instance.

Attributes:

- `id`, stable family key, display name.
- `kind`: `generic` or `custom`.
- `baseKind`: generic primitive/container kind used by custom definitions.
- `createdBy`: nullable for system-defined families.
- `createdAt`, optional retirement marker.

Examples:

- `number` — generic numeric value.
- `digits` — custom number with length/pattern constraints.
- `country-prefix` — custom object/choice definition.
- `phone-number` — custom object composed from country prefix and digits.

### DatatypeVersion

Immutable definition snapshot for one Datatype family. Every event field points to one concrete version, not merely the family.

Attributes:

- `id`, `datatypeId`, positive integer `version`.
- `definition`: JSON schema-like structural definition for objects, arrays, choices, references, and composed custom types.
- `defaultConstraints`: JSON object containing default validation and cardinality rules.
- `createdAt`.

A changed definition creates version `n + 1`; version `n` remains valid for existing fields. Versions are append-only. A referenced version cannot be physically deleted.

### EventField

A field contract declared for one Event. This is not a globally shared column and is not inherited.

Attributes:

- `id`, `eventId`.
- `fieldKey`: stable machine key unique within its event.
- `label`: optional display label.
- `datatypeVersionId`: pinned DatatypeVersion.
- `constraintOverrides`: JSON object. It overrides only allowed defaults for this use.
- `position`: deterministic fallback order within the event.
- `createdAt`, `updatedAt`.

`fieldKey` is the identity used in payload and API responses. Display labels may change without changing stored values.

### EventFieldValue

Optional current value for an EventField. Store values as JSON values after service validation.

- No row means field is absent.
- A row with JSON `null` means explicit null, if the effective constraints permit null.
- A row with any other JSON value is the current value.
- One value row exists per field; history/audit is not part of v1.

The service validates the value against the pinned datatype definition plus effective overrides in the same transaction that writes it. PostgreSQL enforces structural references and basic relational invariants, but cannot generically enforce every datatype rule inside JSON.

### EventLayout and EventLayoutItem

One shared display layout per Event. It is not per user.

`EventLayout` belongs one-to-one to an Event. Each `EventLayoutItem` places one EventField:

- `slot`: `header`, `body`, or `footer`.
- `x`, `y`: non-negative integer grid coordinates.
- `zIndex`: deterministic order for items sharing visual layers.

Semantics are fixed: header is top/pinned, body is main scrollable content, footer is bottom/pinned. The reference schema disallows two fields from occupying the same `(slot, x, y)` cell. An item can be omitted from layout while its value remains valid.

### EventReferenceIndex

Optional query/integrity index for entity references embedded in JSON values, such as attendee objects:

```json
[
  {"userId": "73736"},
  {"userId": "74532"}
]
```

Each row records the source field, optional array index, target kind (`user`, `event`, or another registered entity), target identifier, and the original object fragment. The index is not the source of truth; the EventFieldValue JSON remains authoritative.

Target identifiers are stored without a database foreign key so deleted users/events do not destroy historical values. The service validates strict references at write time. Loose/external references are explicitly allowed only when the datatype definition or override enables them.

## Logical datatype vocabulary

All values are serialized as JSON for the API and value store. Datatypes define validation and rendering; they do not require one SQL column per type.

| Generic kind | Canonical value shape | Main constraints |
|---|---|---|
| `boolean` | `true` / `false` | required, default |
| `number` | JSON number | integer/decimal, min, max, exclusive bounds, precision |
| `text` | JSON string | min/max length, regex, trim/normalization |
| `long_text` | JSON string | max size; markdown is separate when rendering semantics matter |
| `datetime` | RFC 3339 timestamp string | timezone policy, min/max instant |
| `duration` | integer milliseconds or `{milliseconds}` | min/max duration |
| `interval` | `{start, end}` RFC 3339 timestamps | start <= end, open-end policy |
| `coordinates` | `{latitude, longitude}` | geographic bounds; altitude optional |
| `markdown` | JSON string | max size, renderer policy |
| `file` | `{assetId, name, mediaType, size}` | asset existence, size, media type |
| `image` | file shape plus image metadata | media type, dimensions, size |
| `array` | JSON array | item datatype, min/max items, selection/cardinality |
| `object` | JSON object | declared property schemas, required property keys, additional-property policy |
| `entity_reference` | `{entityType, id}` or entity ID | target kind, strict/loose mode |
| `array_of_objects` | array of JSON objects | object schema, required keys, item count, reference validation |

`file` and `image` values contain an opaque `assetId`, not a public filesystem path. Asset metadata and upload/access policy are separate from this model; local disk versus S3-compatible storage remains open.

## Effective constraints

For an EventField, effective constraints are calculated in this order:

1. Generic-kind invariants that cannot be weakened, such as a number being JSON numeric.
2. DatatypeVersion `defaultConstraints`.
3. EventField `constraintOverrides`.

An override may tighten or specialize a default. It must not change the base kind or object schema. The service rejects an override that would make the contract internally inconsistent, such as `min > max` or a default that fails the resulting contract.

Constraint vocabulary:

- `required`: client/service must receive a value on create or the field is invalid.
- `notNull`: explicit JSON null is invalid.
- `defaultValue`: server materializes a value when the field is omitted and the default passes validation.
- `selection`: `single`, `multiple`, or `none`; it describes cardinality for choice/array controls.
- `min`, `max`, `minLength`, `maxLength`, `minItems`, `maxItems`, `regex`, numeric precision/scale, and format-specific bounds.

`optional` means `required = false`; it is not a second storage state. Absence and explicit null remain distinct when `notNull = false`.

## Relationships and invariants

- `User 1—N Event` through `ownerId`.
- `Event 1—N Event` through nullable `parentId`.
- `Datatype 1—N DatatypeVersion`.
- `DatatypeVersion 1—N EventField`.
- `Event 1—N EventField`.
- `EventField 0—1 EventFieldValue`.
- `Event 1—1 EventLayout`; `EventLayout 1—N EventLayoutItem`.
- `EventField 1—N EventReferenceIndex`.
- `fieldKey` is unique per Event, but may repeat in different Events or parent/child branches.
- A field's datatype version never changes in place. Replace the field or create a new field contract when a migration is intentional.
- A hierarchy operation must reject cycles. A service-level maximum traversal depth is required for API safety even though the domain permits unbounded depth.
- Event value, field contract, and reference-index row changes commit atomically. Index rows are rebuilt for a changed value in the same transaction.
- Soft deletion changes state and timestamps for the selected event and all descendants in one transaction. It does not physically delete values, layout, or reference rows.

## Query expectations

V1 must support:

- direct children by `parentId`;
- recursive subtree fetch with a recursive query and a caller/API depth cap;
- owner and visibility filtering;
- field contract plus current value retrieval;
- deterministic field ordering by `position`, then `fieldKey`;
- optional containment/existence queries over JSON values.

Range sorting/filtering on arbitrary dynamic fields is service work and should be promoted to dedicated indexes only after real query requirements are known.
