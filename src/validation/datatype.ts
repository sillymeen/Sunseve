import { ValidationError } from '../domain/errors.js';
import { BASE_KINDS } from '../domain/types.js';
import type { BaseKind, ConstraintSet, DatatypeVersion, JsonValue } from '../domain/types.js';
import { mergeConstraints, validateConstraintOverrides } from './constraints.js';

const baseKindSet: ReadonlySet<string> = new Set<string>(BASE_KINDS);

export function resolveBaseKind(definition: Record<string, JsonValue>): BaseKind {
  const kind = definition.baseKind;
  if (typeof kind !== 'string' || !baseKindSet.has(kind)) throw new ValidationError(`unknown baseKind: ${String(kind)}`);
  return kind as BaseKind;
}

export function effectiveConstraints(version: DatatypeVersion, overrides: unknown): ConstraintSet {
  return mergeConstraints(version.defaultConstraints, validateConstraintOverrides(overrides), resolveBaseKind(version.definition));
}

export function validateValue(version: DatatypeVersion, overrides: unknown, value: JsonValue): ConstraintSet {
  const constraints = effectiveConstraints(version, overrides);
  validateByKind(resolveBaseKind(version.definition), version.definition, constraints, value);
  if (value === null && constraints.notNull) throw new ValidationError('null is not allowed');
  return constraints;
}

export function validateRequiredValue(version: DatatypeVersion, overrides: unknown, value: JsonValue | undefined): JsonValue {
  const constraints = effectiveConstraints(version, overrides);
  if (value === undefined) {
    // A materialized default must pass the full contract, including the
    // `notNull` check that a bare kind check would skip for null.
    if (constraints.defaultValue !== undefined) {
      validateValue(version, overrides, constraints.defaultValue);
      return constraints.defaultValue;
    }
    if (constraints.required) throw new ValidationError('required field is missing');
    return undefined as never;
  }
  validateValue(version, overrides, value);
  return value;
}

// RFC 3339 requires a date, a time, a seconds field, and an offset.
const RFC3339 = /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/;

function instantOf(value: string): number | null {
  if (!RFC3339.test(value)) return null;
  const instant = Date.parse(value);
  return Number.isNaN(instant) ? null : instant;
}

function validateByKind(kind: BaseKind, definition: Record<string, JsonValue>, c: ConstraintSet, value: JsonValue): void {
  if (value === null) return;
  const fail = (message: string): never => { throw new ValidationError(message); };
  switch (kind) {
    case 'boolean': if (typeof value !== 'boolean') fail('expected boolean'); break;
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) fail('expected finite number');
      const numericValue = value as number;
      if (c.integer && !Number.isInteger(numericValue)) fail('expected integer');
      if (c.min !== undefined && numericValue < c.min) fail('number below min');
      if (c.max !== undefined && numericValue > c.max) fail('number above max');
      break;
    }
    case 'text': case 'long_text': case 'markdown': {
      if (typeof value !== 'string') fail('expected string');
      const textValue = value as string;
      if (c.minLength !== undefined && textValue.length < c.minLength) fail('string below minLength');
      if (c.maxLength !== undefined && textValue.length > c.maxLength) fail('string above maxLength');
      if (c.regex !== undefined && !new RegExp(c.regex).test(textValue)) fail('string does not match regex');
      break;
    }
    case 'datetime': {
      const instant = typeof value === 'string' ? instantOf(value) : null;
      if (instant === null) fail('expected RFC 3339 datetime');
      if (c.min !== undefined && (instant as number) < c.min) fail('datetime before min');
      if (c.max !== undefined && (instant as number) > c.max) fail('datetime after max');
      break;
    }
    case 'duration': {
      // Integer milliseconds or {milliseconds}. NaN and Infinity are not JSON
      // numbers even though typeof calls them numbers.
      const milliseconds = typeof value === 'number' ? value : isObject(value) ? (value as Record<string, JsonValue>).milliseconds : undefined;
      if (typeof milliseconds !== 'number' || !Number.isFinite(milliseconds)) fail('expected duration');
      if (c.min !== undefined && (milliseconds as number) < c.min) fail('duration below min');
      if (c.max !== undefined && (milliseconds as number) > c.max) fail('duration above max');
      break;
    }
    case 'interval': {
      const intervalValue = value as Record<string, JsonValue>;
      if (!isObject(intervalValue) || typeof intervalValue.start !== 'string' || typeof intervalValue.end !== 'string') fail('expected valid interval');
      const start = instantOf(intervalValue.start as string);
      const end = instantOf(intervalValue.end as string);
      if (start === null || end === null || start > end) fail('expected valid interval');
      break;
    }
    case 'coordinates': {
      const coordinates = value as Record<string, JsonValue>;
      const latitude = coordinates?.latitude;
      const longitude = coordinates?.longitude;
      if (!isObject(coordinates) || typeof latitude !== 'number' || typeof longitude !== 'number' || !Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) fail('expected valid coordinates');
      break;
    }
    case 'file': case 'image': {
      const file = value as Record<string, JsonValue>;
      if (!isObject(file) || typeof file.assetId !== 'string' || typeof file.name !== 'string' || typeof file.mediaType !== 'string' || typeof file.size !== 'number') fail('expected file metadata');
      break;
    }
    case 'array': case 'array_of_objects': {
      const array = value as JsonValue[];
      if (!Array.isArray(array)) fail('expected array');
      if (c.minItems !== undefined && array.length < c.minItems) fail('array below minItems');
      if (c.maxItems !== undefined && array.length > c.maxItems) fail('array above maxItems');
      // `selection` is the cardinality rule for choice and array controls.
      if (c.selection === 'none' && array.length > 0) fail('selection none allows no items');
      if (c.selection === 'single' && array.length > 1) fail('selection single allows at most one item');
      if (kind === 'array_of_objects' && !array.every(isObject)) fail('expected array of objects');
      break;
    }
    case 'object':
      if (!isObject(value)) fail('expected object');
      validateObjectDefinition(definition, c, value as Record<string, JsonValue>);
      break;
    case 'entity_reference': {
      const referenceValue = value as string | Record<string, JsonValue>;
      if (!(typeof referenceValue === 'string' || (isObject(referenceValue) && typeof referenceValue.entityType === 'string' && typeof referenceValue.id === 'string'))) fail('expected entity reference');
      break;
    }
    default:
      throw new ValidationError(`unknown baseKind: ${String(kind)}`);
  }
}

function validateObjectDefinition(definition: Record<string, JsonValue>, constraints: ConstraintSet, value: Record<string, JsonValue>): void {
  const properties = isObject(definition.properties) ? definition.properties : {};
  const required = Array.isArray(definition.required) ? definition.required.filter((v): v is string => typeof v === 'string') : [];
  for (const key of required) if (!(key in value)) throw new ValidationError(`missing property: ${key}`);
  if (definition.additionalProperties === false) for (const key of Object.keys(value)) if (!(key in properties)) throw new ValidationError(`unknown property: ${key}`);
  // A property schema with a baseKind is validated like a nested value; one
  // without a baseKind contributes only its required/additional rules.
  for (const [key, propertyDefinition] of Object.entries(properties)) {
    if (!(key in value) || value[key] === undefined || !isObject(propertyDefinition)) continue;
    const property = propertyDefinition as Record<string, JsonValue>;
    if (typeof property.baseKind !== 'string') continue;
    const propertyConstraints = isObject(property.constraints) ? validateConstraintOverrides(property.constraints) : ({} as ConstraintSet);
    validateByKind(resolveBaseKind(property), property, propertyConstraints, value[key]);
  }
  void constraints;
}

function isObject(value: unknown): value is Record<string, any> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
