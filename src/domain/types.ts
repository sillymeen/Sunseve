export const BASE_KINDS = [
  'boolean', 'number', 'text', 'long_text', 'datetime', 'duration',
  'interval', 'coordinates', 'markdown', 'file', 'image', 'array',
  'object', 'entity_reference', 'array_of_objects',
] as const;

export type BaseKind = (typeof BASE_KINDS)[number];
export type Visibility = 'private' | 'public';
export type EventState = 'active' | 'archived' | 'soft_deleted';
export type LayoutSlot = 'header' | 'body' | 'footer';
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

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
  [key: string]: JsonValue | undefined;
}

export interface DatatypeVersion {
  id: string;
  datatypeFamilyId: string;
  version: number;
  definition: Record<string, JsonValue>;
  defaultConstraints: ConstraintSet;
}

export interface EventFieldContract {
  id: string;
  eventId: string;
  fieldKey: string;
  label: string | null;
  datatypeVersionId: string;
  constraintOverrides: ConstraintSet;
  position: number;
}

export interface AuthenticatedUser {
  id: string;
  provider: string;
  subject: string;
  email?: string;
  isAdmin?: boolean;
}

export interface ReferenceIndexEntry {
  arrayIndex: number | null;
  targetKind: string;
  targetId: string;
  valueFragment: Record<string, JsonValue>;
}
