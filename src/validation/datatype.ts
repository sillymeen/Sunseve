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
    if (constraints.defaultValue !== undefined) {
      validateByKind(resolveBaseKind(version.definition), version.definition, constraints, constraints.defaultValue);
      return constraints.defaultValue;
    }
    if (constraints.required) throw new ValidationError('required field is missing');
    return undefined as never;
  }
  validateValue(version, overrides, value);
  return value;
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
    case 'datetime':
      if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) fail('expected RFC 3339 datetime');
      break;
    case 'duration': {
      const durationValue = value as number | Record<string, JsonValue>;
      if (!(typeof durationValue === 'number' || (isObject(durationValue) && typeof durationValue.milliseconds === 'number'))) fail('expected duration');
      break;
    }
    case 'interval': {
      const intervalValue = value as Record<string, JsonValue>;
      if (!isObject(intervalValue) || typeof intervalValue.start !== 'string' || typeof intervalValue.end !== 'string' || Date.parse(intervalValue.start) > Date.parse(intervalValue.end)) fail('expected valid interval');
      break;
    }
    case 'coordinates': {
      const coordinates = value as Record<string, JsonValue>;
      if (!isObject(coordinates) || typeof coordinates.latitude !== 'number' || typeof coordinates.longitude !== 'number' || (coordinates.latitude as number) < -90 || (coordinates.latitude as number) > 90 || (coordinates.longitude as number) < -180 || (coordinates.longitude as number) > 180) fail('expected valid coordinates');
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
  void constraints;
}

function isObject(value: unknown): value is Record<string, any> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
