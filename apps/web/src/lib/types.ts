// API types, mirroring openapi/openapi.yaml. Keep in sync by hand for now;
// the spec is the source of truth (`pnpm -C .. openapi:check` guards the server).

export type BaseKind =
  | 'boolean' | 'number' | 'text' | 'long_text' | 'datetime' | 'duration'
  | 'interval' | 'coordinates' | 'markdown' | 'file' | 'image' | 'array'
  | 'object' | 'entity_reference' | 'array_of_objects';

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type EventState = 'active' | 'archived' | 'soft_deleted';
export type Visibility = 'private' | 'public';

export interface Event {
  id: string;
  parentId: string | null;
  typeKey: string;
  ownerId: string;
  visibility: Visibility;
  state: EventState;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConstraintSet {
  required?: boolean;
  notNull?: boolean;
  defaultValue?: JsonValue;
  selection?: 'single' | 'multiple' | 'none';
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  regex?: string;
  integer?: boolean;
  precision?: number;
  scale?: number;
  timezone?: string;
  looseReferences?: boolean;
}

export interface DatatypeDefinition {
  baseKind: BaseKind;
  [key: string]: JsonValue | BaseKind;
}

export interface DatatypeFamily {
  id: string;
  key: string;
  displayName: string;
  kind: string;
  baseKind: BaseKind;
  createdBy: string | null;
  createdAt: string;
  retiredAt: string | null;
}

export interface DatatypeVersion {
  id: string;
  version: number;
  definition: DatatypeDefinition;
  defaultConstraints: ConstraintSet;
  createdAt?: string;
}

export interface DatatypeFamilyWithVersions extends DatatypeFamily {
  versions: DatatypeVersion[];
}

export interface EventField {
  id: string;
  eventId: string;
  fieldKey: string;
  label: string | null;
  datatypeVersionId: string;
  constraintOverrides: ConstraintSet;
  position: number;
  value: JsonValue;
  hasValue: boolean;
}

export type LayoutSlot = 'header' | 'body' | 'footer';

export interface LayoutItem {
  eventFieldId: string;
  slot: LayoutSlot;
  x: number;
  y: number;
  zIndex: number;
}

export interface Layout {
  eventId: string;
  items: LayoutItem[];
}

export interface AssetMetadata {
  id: string;
  eventId: string | null;
  name: string;
  mediaType: string;
  size: number;
  createdAt: string;
}

/** The stored value of a `file` or `image` field. */
export interface FileValue {
  assetId: string;
  name: string;
  mediaType: string;
  size: number;
}

export interface User {
  id: string;
  email: string;
  displayName: string | null;
  retiredAt: string | null;
  emailVerifiedAt: string | null;
  isAdmin: boolean;
  hasPassword: boolean;
}

export interface Session {
  accessToken: string;
  user: User;
}

export interface VersionInfo {
  name: string;
  version: string;
  commit: string | null;
  nodeVersion: string;
}

export interface HealthInfo {
  status: 'ok' | 'degraded';
  database: boolean;
}
