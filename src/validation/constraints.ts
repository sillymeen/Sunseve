import { z } from 'zod';
import { ConflictError, ValidationError } from '../domain/errors.js';
import type { ConstraintSet, JsonValue } from '../domain/types.js';

const constraintKeys = new Set([
  'required', 'notNull', 'defaultValue', 'selection', 'min', 'max', 'minLength',
  'maxLength', 'minItems', 'maxItems', 'regex', 'integer', 'precision', 'scale',
  'timezone', 'looseReferences',
]);

export const constraintSetSchema = z.record(z.unknown()).superRefine((value, ctx) => {
  for (const key of Object.keys(value)) {
    if (!constraintKeys.has(key)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `unknown constraint: ${key}` });
  }
  for (const key of ['required', 'notNull', 'integer', 'looseReferences']) {
    if (key in value && typeof value[key] !== 'boolean') ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${key} must be boolean` });
  }
  for (const key of ['min', 'max', 'minLength', 'maxLength', 'minItems', 'maxItems', 'precision', 'scale']) {
    if (key in value && (typeof value[key] !== 'number' || !Number.isFinite(value[key] as number))) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${key} must be finite number` });
  }
  if ('selection' in value && !['single', 'multiple', 'none'].includes(String(value.selection))) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid selection' });
  if ('regex' in value && typeof value.regex !== 'string') ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'regex must be string' });
});

export function validateConstraintOverrides(input: unknown): ConstraintSet {
  const parsed = constraintSetSchema.safeParse(input ?? {});
  if (!parsed.success) throw new ValidationError(parsed.error.issues.map((issue) => issue.message).join('; '));
  const value = parsed.data as ConstraintSet;
  if (value.min !== undefined && value.max !== undefined && value.min > value.max) throw new ConflictError('min cannot exceed max');
  if (value.minLength !== undefined && value.maxLength !== undefined && value.minLength > value.maxLength) throw new ConflictError('minLength cannot exceed maxLength');
  if (value.minItems !== undefined && value.maxItems !== undefined && value.minItems > value.maxItems) throw new ConflictError('minItems cannot exceed maxItems');
  if (value.scale !== undefined && value.precision !== undefined && value.scale > value.precision) throw new ConflictError('scale cannot exceed precision');
  return value;
}

export function mergeConstraints(defaults: ConstraintSet, overrides: ConstraintSet, baseKind: string): ConstraintSet {
  const merged = { ...defaults, ...overrides };
  validateConstraintOverrides(merged);
  if (baseKind === 'number' && merged.integer === true && merged.scale && merged.scale > 0) throw new ConflictError('integer numbers cannot have scale');
  if (merged.defaultValue !== undefined && !isJsonValue(merged.defaultValue)) throw new ValidationError('defaultValue must be JSON');
  return merged;
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') return true;
  if (Array.isArray(value)) return value.every(isJsonValue);
  return typeof value === 'object' && value !== null && Object.values(value).every(isJsonValue);
}
